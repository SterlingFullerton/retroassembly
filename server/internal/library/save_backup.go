package library

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"retroassembly/server/internal/db"
	"retroassembly/server/internal/failure"
	"retroassembly/server/internal/files"
)

// A backup of a player's saves of one game: a zip of the files as they're stored (every emulator's saves of the game
// and their kept versions, and the snapshots with their pictures), and a manifest.json that says what each is. It's
// made to be put back on the game's page, on this server or another

const (
	saveBackupFormat   = "retroassembly-saves"
	saveBackupVersion  = 1
	saveBackupManifest = "manifest.json"
)

// SaveBackupManifest is a backup's manifest.json
type SaveBackupManifest struct {
	Format     string               `json:"format"`
	Version    int                  `json:"version"`
	ExportedAt time.Time            `json:"exportedAt"`
	Game       SaveBackupGame       `json:"game"`
	GameSaves  []SaveBackupGameSave `json:"gameSaves"`
	States     []SaveBackupState    `json:"states"`
}

// SaveBackupGame is the game a backup's saves are of: how one put back elsewhere is checked to be the same game's
type SaveBackupGame struct {
	FileName string `json:"fileName"`
	Platform string `json:"platform"`
	Title    string `json:"title"`
}

// SaveBackupGameSave is a version of the game's own save with an emulator
type SaveBackupGameSave struct {
	Core      string    `json:"core"`
	CreatedAt time.Time `json:"createdAt"`
	// The file's extension, as the emulator names it
	FileType string `json:"fileType"`
	// Whether it's the version the emulator's games start from: its newest
	InUse bool   `json:"inUse"`
	Path  string `json:"path"`
	Sha1  string `json:"sha1"`
	Size  int64  `json:"size"`
}

// SaveBackupState is a snapshot and its picture
type SaveBackupState struct {
	Core          string            `json:"core"`
	CoreOptions   map[string]string `json:"coreOptions,omitempty"`
	CreatedAt     time.Time         `json:"createdAt"`
	Disc          *int64            `json:"disc,omitempty"`
	Path          string            `json:"path"`
	Size          int64             `json:"size"`
	ThumbnailPath string            `json:"thumbnailPath"`
	Type          string            `json:"type"`
}

var errNoSavesToBackUp = failure.New(http.StatusNotFound, "This game has no saves to back up")

// SaveBackup is a player's saves of a game, found and ready to be written as a backup
type SaveBackup struct {
	// The backup's file name
	Name string

	gameSaves []*GameSave
	rom       Rom
	states    []*State
	storage   files.Storage
}

// allGameSaves is the kept versions of a game's save with every emulator, each emulator's newest first
func allGameSaves(ctx context.Context, scope Scope, rom string) ([]*GameSave, error) {
	rows, err := scope.Database.QueryContext(ctx,
		`SELECT `+gameSaveColumns+` FROM game_saves WHERE user_id = ? AND status = ? AND rom_id = ?
		ORDER BY core, created_at DESC, rowid DESC`, scope.User.ID, db.StatusNormal, rom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var saves []*GameSave
	for rows.Next() {
		save, err := scanGameSave(rows)
		if err != nil {
			return nil, err
		}
		saves = append(saves, save)
	}
	return saves, rows.Err()
}

// A file name's characters that some computer wouldn't keep
var unsafeInFileNames = strings.NewReplacer("/", "-", "\\", "-", ":", "-", "*", "-", "?", "-", "\"", "'", "<", "-",
	">", "-", "|", "-")

// FindSaveBackup is the player's own saves of a game, to back up: its saves with every emulator, and its snapshots
// unless they're left out. A game with none has nothing to back up
func FindSaveBackup(ctx context.Context, scope Scope, romID string, withStates bool) (*SaveBackup, error) {
	rom, err := FindRom(ctx, scope, romID)
	if err != nil {
		return nil, err
	}
	backup := &SaveBackup{rom: rom, storage: scope.Storage}
	if backup.gameSaves, err = allGameSaves(ctx, scope, rom.ID); err != nil {
		return nil, err
	}
	if withStates {
		if backup.states, err = GetStates(ctx, scope, StatesQuery{Rom: rom.ID, Type: "any"}); err != nil {
			return nil, err
		}
	}
	if len(backup.gameSaves)+len(backup.states) == 0 {
		return nil, errNoSavesToBackUp
	}
	name := strings.TrimSuffix(rom.FileName, path.Ext(rom.FileName))
	backup.Name = unsafeInFileNames.Replace(name) + " saves " + time.Now().Format("2006-01-02") + ".zip"
	return backup, nil
}

// add writes a stored file into the zip, and is its size. A file that's gone from the disk is left out
func (b *SaveBackup) add(archive *zip.Writer, name, fileID string, method uint16) (int64, bool, error) {
	filePath, ok := b.storage.Path(fileID)
	if !ok {
		return 0, false, nil
	}
	file, err := os.Open(filePath)
	if errors.Is(err, os.ErrNotExist) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	defer file.Close()
	entry, err := archive.CreateHeader(&zip.FileHeader{Name: name, Method: method, Modified: time.Now()})
	if err != nil {
		return 0, false, err
	}
	size, err := io.Copy(entry, file)
	return size, err == nil, err
}

// Write writes the backup as a zip. The manifest comes last, so it lists only the files that were there to write
func (b *SaveBackup) Write(w io.Writer) error {
	archive := zip.NewWriter(w)
	manifest := SaveBackupManifest{
		Format: saveBackupFormat, Version: saveBackupVersion, ExportedAt: time.Now().UTC().Truncate(time.Millisecond),
		Game:      SaveBackupGame{FileName: b.rom.FileName, Platform: b.rom.Platform, Title: b.rom.Title},
		GameSaves: []SaveBackupGameSave{}, States: []SaveBackupState{},
	}

	inUse := map[string]bool{}
	for index, save := range b.gameSaves {
		fileType := strings.TrimPrefix(path.Ext(save.FileID), ".")
		name := path.Join("game-saves", save.Core, strconv.Itoa(index+1)+"."+fileType)
		size, ok, err := b.add(archive, name, save.FileID, zip.Deflate)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		manifest.GameSaves = append(manifest.GameSaves, SaveBackupGameSave{
			Core: save.Core, CreatedAt: time.Time(save.CreatedAt).UTC(), FileType: fileType, InUse: !inUse[save.Core],
			Path: name, Sha1: save.Sha1, Size: size,
		})
		inUse[save.Core] = true
	}

	for index, state := range b.states {
		number := strconv.Itoa(index + 1)
		name := path.Join("states", number+".state")
		size, ok, err := b.add(archive, name, state.FileID, zip.Deflate)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		// A picture is compressed already
		thumbnail := path.Join("states", number+path.Ext(state.ThumbnailFileID))
		if _, ok, err = b.add(archive, thumbnail, state.ThumbnailFileID, zip.Store); err != nil {
			return err
		}
		if !ok {
			thumbnail = ""
		}
		manifest.States = append(manifest.States, SaveBackupState{
			Core: state.Core, CoreOptions: state.CoreOptions, CreatedAt: time.Time(state.CreatedAt).UTC(), Disc: state.Disc,
			Path: name, Size: size, ThumbnailPath: thumbnail, Type: state.Type,
		})
	}

	entry, err := archive.Create(saveBackupManifest)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(entry)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(manifest); err != nil {
		return err
	}
	return archive.Close()
}
