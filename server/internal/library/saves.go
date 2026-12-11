package library

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"

	"retroassembly/server/internal/auth"
	"retroassembly/server/internal/db"
	"retroassembly/server/internal/failure"
	"retroassembly/server/internal/files"
)

// SavedGame is a game the player has saves of, as their settings list it: what it is, how many saves and snapshots
// they have of it, what those take on disk, and when the newest was made
type SavedGame struct {
	// The pictures of the game the server has, when it knows: see withCovers
	CoverCandidates []string `json:"coverCandidates,omitempty"`
	FileName        string   `json:"fileName"`
	// The cover the game was given by hand, if it was
	GameBoxartFileIDs string `json:"gameBoxartFileIds"`
	// The name the player gave the game, when they gave one: the browser names it from its file otherwise
	GameTitle string `json:"gameTitle"`
	// How many kept versions of the game's own save, over every emulator
	GameSaves int    `json:"gameSaves"`
	ID        string `json:"id"`
	// Whether the game is in the library. A game that was removed keeps its saves, for it being added again
	InLibrary bool `json:"inLibrary"`
	// The automatic snapshots past the newest few, which a clean-up deletes, and what they take on disk
	OlderSnapshots     int    `json:"olderSnapshots"`
	OlderSnapshotsSize int64  `json:"olderSnapshotsSize"`
	Platform           string `json:"platform"`
	// What the game's pictures are found from
	RawGameMetadata json.RawMessage `json:"rawGameMetadata,omitempty"`
	Size            int64           `json:"size"`
	Snapshots       int             `json:"snapshots"`
	Title           string          `json:"title"`
	UpdatedAt       auth.JSTime     `json:"updatedAt"`
}

// SavesOverview is all a player's saves by game, the newest first, with what their saves take on disk and what they
// may take: no quota is 0, as it is for an admin, who has none
type SavesOverview struct {
	Games []*SavedGame `json:"games"`
	Quota int64        `json:"quota"`
	Used  int64        `json:"used"`
}

// fileSize is what a stored file takes on disk, or nothing for one that's gone
func fileSize(storage files.Storage, fileID string) int64 {
	filePath, ok := storage.Path(fileID)
	if !ok {
		return 0
	}
	info, err := os.Stat(filePath)
	if err != nil {
		return 0
	}
	return info.Size()
}

// ListSavedGames is the player's own saves by game: every game they have a save or a snapshot of, in the library or
// removed from it. A removed game's saves were kept all along, unseen; here they're seen, and can be downloaded or
// deleted
func ListSavedGames(ctx context.Context, scope Scope, quota int64) (*SavesOverview, error) {
	games := map[string]*SavedGame{}
	latest := map[string]time.Time{}
	note := func(rom string, at time.Time) *SavedGame {
		game := games[rom]
		if game == nil {
			game = &SavedGame{ID: rom}
			games[rom] = game
		}
		if at.After(latest[rom]) {
			latest[rom] = at
		}
		return game
	}

	saves, err := scope.Database.QueryContext(ctx,
		`SELECT rom_id, size, created_at FROM game_saves WHERE user_id = ? AND status = ?`,
		scope.User.ID, db.StatusNormal)
	if err != nil {
		return nil, err
	}
	for saves.Next() {
		var (
			rom       string
			size      int64
			createdAt int64
		)
		if err := saves.Scan(&rom, &size, &createdAt); err != nil {
			saves.Close()
			return nil, err
		}
		game := note(rom, time.UnixMilli(createdAt))
		game.GameSaves++
		game.Size += size
	}
	saves.Close()
	if err := saves.Err(); err != nil {
		return nil, err
	}

	states, err := scope.Database.QueryContext(ctx,
		`SELECT rom_id, file_id, thumbnail_file_id, created_at FROM states WHERE user_id = ? AND status = ?`,
		scope.User.ID, db.StatusNormal)
	if err != nil {
		return nil, err
	}
	for states.Next() {
		var (
			rom, fileID, thumbnailFileID string
			createdAt                    int64
		)
		if err := states.Scan(&rom, &fileID, &thumbnailFileID, &createdAt); err != nil {
			states.Close()
			return nil, err
		}
		game := note(rom, time.UnixMilli(createdAt))
		game.Snapshots++
		game.Size += fileSize(scope.Storage, fileID) + fileSize(scope.Storage, thumbnailFileID)
	}
	states.Close()
	if err := states.Err(); err != nil {
		return nil, err
	}

	older, err := olderSnapshots(ctx, scope, "")
	if err != nil {
		return nil, err
	}
	for _, old := range older {
		if game := games[old.romID]; game != nil {
			game.OlderSnapshots++
			game.OlderSnapshotsSize += fileSize(scope.Storage, old.fileID) + fileSize(scope.Storage, old.thumbnailFileID)
		}
	}

	overview := &SavesOverview{Games: []*SavedGame{}, Used: savesSize(scope.Storage, scope.User.ID, nil)}
	if !scope.User.IsAdmin() && quota > 0 {
		overview.Quota = quota
	}
	for id, game := range games {
		rom, status, err := findKeptRom(ctx, scope, id)
		if err != nil {
			// Saves of a game with no record at all: nothing to name them by, so they're left out
			continue
		}
		game.FileName, game.Platform, game.Title = rom.FileName, rom.Platform, rom.Title
		var (
			given, boxart sql.NullString
			metadata      []byte
		)
		if err := scope.Database.QueryRowContext(ctx,
			`SELECT game_title, game_boxart_file_ids, raw_game_metadata FROM roms WHERE id = ?`, id,
		).Scan(&given, &boxart, &metadata); err == nil {
			game.GameTitle = strings.TrimSpace(given.String)
			game.GameBoxartFileIDs = boxart.String
			if json.Valid(metadata) {
				game.RawGameMetadata = metadata
			}
		}
		game.InLibrary = status == db.StatusNormal
		game.UpdatedAt = auth.JSTime(latest[id])
		overview.Games = append(overview.Games, game)
	}
	sort.Slice(overview.Games, func(i, j int) bool {
		a, b := overview.Games[i], overview.Games[j]
		if at, bt := latest[a.ID], latest[b.ID]; !at.Equal(bt) {
			return at.After(bt)
		}
		return a.ID < b.ID
	})
	return overview, nil
}

// findKeptRom is a game of the library by its id, removed or not, and which it is
func findKeptRom(ctx context.Context, scope Scope, id string) (Rom, int, error) {
	var (
		rom    Rom
		status int
	)
	err := scope.Database.QueryRowContext(ctx,
		`SELECT id, platform, file_id, file_name, COALESCE(NULLIF(game_title, ''), NULLIF(game_name, ''), file_name),
		COALESCE(disc_group, ''), status FROM roms WHERE user_id = ? AND id = ? LIMIT 1`,
		scope.LibraryOwnerID, id,
	).Scan(&rom.ID, &rom.Platform, &rom.FileID, &rom.FileName, &rom.Title, &rom.DiscGroup, &status)
	if err == sql.ErrNoRows {
		return Rom{}, 0, errRomNotFound
	}
	return rom, status, err
}

var errNoSavesOfGame = failure.New(http.StatusNotFound, "You have no saves of this game")

// DeleteSavesOfGame deletes all the player's own saves of a game, and their files: every kept version of its save
// with every emulator, and every snapshot. Nobody else's are touched. It's how many of each were deleted
func DeleteSavesOfGame(ctx context.Context, scope Scope, romID string) (gameSaves, snapshots int, err error) {
	rows, err := scope.Database.QueryContext(ctx,
		`SELECT id FROM states WHERE user_id = ? AND status = ? AND rom_id = ?`, scope.User.ID, db.StatusNormal, romID)
	if err != nil {
		return 0, 0, err
	}
	var stateIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, 0, err
		}
		stateIDs = append(stateIDs, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}
	if snapshots, err = DeleteStates(ctx, scope, stateIDs); err != nil {
		return 0, 0, err
	}

	deleted, err := scope.Database.QueryContext(ctx,
		`UPDATE game_saves SET status = ?, updated_at = ? WHERE user_id = ? AND status = ? AND rom_id = ?
		RETURNING file_id`, db.StatusDeleted, db.Millis(time.Now()), scope.User.ID, db.StatusNormal, romID)
	if err != nil {
		return 0, snapshots, err
	}
	var fileIDs []string
	for deleted.Next() {
		var fileID string
		if err := deleted.Scan(&fileID); err != nil {
			deleted.Close()
			return 0, snapshots, err
		}
		fileIDs = append(fileIDs, fileID)
	}
	deleted.Close()
	if err := deleted.Err(); err != nil {
		return 0, snapshots, err
	}
	for _, fileID := range fileIDs {
		scope.Storage.Delete(fileID)
	}
	if len(fileIDs)+snapshots == 0 {
		return 0, 0, errNoSavesOfGame
	}
	return len(fileIDs), snapshots, nil
}

// KeptAutoSnapshots is how many of a game's newest automatic snapshots a clean-up leaves
const KeptAutoSnapshots = 3

type olderSnapshot struct{ id, romID, fileID, thumbnailFileID string }

// olderSnapshots are the player's automatic snapshots past the newest few of each game: of one game, or of every
// game for no game named. Snapshots made by hand are never among them
func olderSnapshots(ctx context.Context, scope Scope, romID string) ([]olderSnapshot, error) {
	query := `SELECT id, rom_id, file_id, thumbnail_file_id FROM states
		WHERE user_id = ? AND status = ? AND type = 'auto'`
	arguments := []any{scope.User.ID, db.StatusNormal}
	if romID != "" {
		query += ` AND rom_id = ?`
		arguments = append(arguments, romID)
	}
	rows, err := scope.Database.QueryContext(ctx, query+` ORDER BY rom_id, created_at DESC, id DESC`, arguments...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var (
		older []olderSnapshot
		seen  = map[string]int{}
	)
	for rows.Next() {
		var snapshot olderSnapshot
		if err := rows.Scan(&snapshot.id, &snapshot.romID, &snapshot.fileID, &snapshot.thumbnailFileID); err != nil {
			return nil, err
		}
		seen[snapshot.romID]++
		if seen[snapshot.romID] > KeptAutoSnapshots {
			older = append(older, snapshot)
		}
	}
	return older, rows.Err()
}

// DeleteOlderSnapshots deletes the player's automatic snapshots past the newest few, of one game or of every game
// for no game named, and their files. It's how many were deleted and what they took on disk
func DeleteOlderSnapshots(ctx context.Context, scope Scope, romID string) (int, int64, error) {
	older, err := olderSnapshots(ctx, scope, romID)
	if err != nil {
		return 0, 0, err
	}
	var (
		ids  []string
		size int64
	)
	for _, old := range older {
		ids = append(ids, old.id)
		size += fileSize(scope.Storage, old.fileID) + fileSize(scope.Storage, old.thumbnailFileID)
	}
	deleted, err := DeleteStates(ctx, scope, ids)
	return deleted, size, err
}

// SnapshotsOfGame are the player's own snapshots of a game, taken by hand and automatic, newest first, whether or not
// the game is still in the library
func SnapshotsOfGame(ctx context.Context, scope Scope, romID string) ([]*State, error) {
	if _, _, err := findKeptRom(ctx, scope, romID); err != nil {
		return nil, err
	}
	return statesOf(ctx, scope, StatesQuery{Rom: romID, Type: "any"})
}
