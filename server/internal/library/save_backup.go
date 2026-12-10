package library

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path"
	"sort"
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

// ErrNotSaveBackup refuses a file that isn't a backup of a game's saves, or one whose files aren't what its manifest
// says
var ErrNotSaveBackup = failure.New(http.StatusBadRequest, "Not a backup of a game's saves")

var (
	errBackupOtherConsole = failure.New(http.StatusBadRequest, "This backup is of a game for another console")
	errBackupTooLarge     = failure.New(http.StatusRequestEntityTooLarge, "This backup is too large")
)

const (
	// The most a manifest, a snapshot's picture, and everything put back from one backup may take once unpacked: a zip
	// can unpack to far more than was uploaded
	maxBackupManifestSize  = 4 << 20
	maxBackupThumbnailSize = 8 << 20
	maxBackupSize          = 4 << 30
	// The most saves a manifest may list: far more than a game's page ever keeps
	maxBackupSaves = 5000
)

// SaveBackupRestore is a backup being put back on a game
type SaveBackupRestore struct {
	Archive *zip.Reader
	// Whether the player has said to put it back though it was made from a game with another file name
	Confirmed bool
	// Whether a save is of an emulator the app runs: any other is left out
	KnownCore func(core string) bool
	// How many bytes a player's saves may take: see CheckSavesQuota
	Quota int64
	Rom   string
}

// SaveBackupResult is what was put back from a backup
type SaveBackupResult struct {
	// How many emulators' game saves were put in use, and how many snapshots were added
	GameSaves int `json:"gameSaves"`
	States    int `json:"states"`
	// The game the backup was made from, when it's another than this one and the player hasn't confirmed: nothing was
	// put back
	OtherGame *SaveBackupGame `json:"otherGame"`
}

// atMost reads no more than a zip says a file holds: one that goes on isn't what its manifest says
type atMost struct {
	left   int64
	reader io.Reader
}

func (a *atMost) Read(buffer []byte) (int, error) {
	count, err := a.reader.Read(buffer)
	a.left -= int64(count)
	if a.left < 0 {
		return count, ErrNotSaveBackup
	}
	return count, err
}

func openBackupFile(file *zip.File) (io.ReadCloser, error) {
	content, err := file.Open()
	if err != nil {
		return nil, ErrNotSaveBackup
	}
	return struct {
		io.Reader
		io.Closer
	}{&atMost{left: int64(file.UncompressedSize64), reader: content}, content}, nil
}

func readBackupFile(file *zip.File) ([]byte, error) {
	content, err := openBackupFile(file)
	if err != nil {
		return nil, err
	}
	defer content.Close()
	body, err := io.ReadAll(content)
	if err != nil {
		return nil, ErrNotSaveBackup
	}
	return body, nil
}

func readBackupManifest(files map[string]*zip.File) (*SaveBackupManifest, error) {
	file := files[saveBackupManifest]
	if file == nil || file.UncompressedSize64 > maxBackupManifestSize {
		return nil, ErrNotSaveBackup
	}
	body, err := readBackupFile(file)
	if err != nil {
		return nil, err
	}
	var manifest SaveBackupManifest
	if json.Unmarshal(body, &manifest) != nil || manifest.Format != saveBackupFormat || manifest.Version != saveBackupVersion {
		return nil, ErrNotSaveBackup
	}
	if len(manifest.GameSaves)+len(manifest.States) > maxBackupSaves {
		return nil, errBackupTooLarge
	}
	return &manifest, nil
}

// A game save to put back, and whether at the time it was made rather than as the newest
type backupGameSave struct {
	file   *zip.File
	keepAt bool
	save   SaveBackupGameSave
}

// gameSavesToRestore are the game saves to put back. An emulator the player has no save of the game with gets every
// version, at the times they were made, as they were. One they have a save with gets only the version that was in use,
// as its newest: the save they had stays among the earlier versions, to go back to. A save the same as theirs is left
func gameSavesToRestore(ctx context.Context, scope Scope, input SaveBackupRestore, rom Rom, manifest *SaveBackupManifest,
	files map[string]*zip.File) ([]backupGameSave, error) {
	var cores []string
	versions := map[string][]backupGameSave{}
	for _, save := range manifest.GameSaves {
		file := files[save.Path]
		if file == nil || save.FileType == "" || !ValidFileType(save.FileType) || !input.KnownCore(save.Core) {
			continue
		}
		if versions[save.Core] == nil {
			cores = append(cores, save.Core)
		}
		versions[save.Core] = append(versions[save.Core], backupGameSave{file: file, save: save})
	}

	var restored []backupGameSave
	for _, core := range cores {
		latest, err := LatestGameSave(ctx, scope, core, rom.ID)
		if err != nil {
			return nil, err
		}
		if latest == nil {
			oldestFirst := versions[core]
			sort.SliceStable(oldestFirst, func(i, j int) bool {
				return oldestFirst[i].save.CreatedAt.Before(oldestFirst[j].save.CreatedAt)
			})
			for _, version := range oldestFirst {
				version.keepAt = true
				restored = append(restored, version)
			}
			continue
		}
		inUse := versions[core][0]
		for _, version := range versions[core] {
			if version.save.InUse {
				inUse = version
				break
			}
		}
		if inUse.save.Sha1 != latest.Sha1 {
			restored = append(restored, inUse)
		}
	}
	return restored, nil
}

// How a snapshot is told from the player's others: its emulator, when it was made and its size
func stateKey(core string, createdAt time.Time, size int64) string {
	return core + "|" + strconv.FormatInt(db.Millis(createdAt), 10) + "|" + strconv.FormatInt(size, 10)
}

type backupState struct {
	file      *zip.File
	state     SaveBackupState
	thumbnail *zip.File
}

// statesToRestore are the snapshots to put back: those the player doesn't have already
func statesToRestore(ctx context.Context, scope Scope, input SaveBackupRestore, rom Rom, manifest *SaveBackupManifest,
	files map[string]*zip.File) ([]backupState, error) {
	existing, err := GetStates(ctx, scope, StatesQuery{Rom: rom.ID, Type: "any"})
	if err != nil {
		return nil, err
	}
	have := map[string]bool{}
	for _, state := range existing {
		if filePath, ok := scope.Storage.Path(state.FileID); ok {
			if info, err := os.Stat(filePath); err == nil {
				have[stateKey(state.Core, time.Time(state.CreatedAt), info.Size())] = true
			}
		}
	}
	var restored []backupState
	for _, state := range manifest.States {
		file := files[state.Path]
		if file == nil || !input.KnownCore(state.Core) || (state.Type != "auto" && state.Type != "manual") {
			continue
		}
		key := stateKey(state.Core, state.CreatedAt, int64(file.UncompressedSize64))
		if have[key] {
			continue
		}
		have[key] = true
		restored = append(restored, backupState{file: file, state: state, thumbnail: files[state.ThumbnailPath]})
	}
	return restored, nil
}

// The pictures a snapshot is kept with, by their extensions
var thumbnailExtensions = map[string]bool{".png": true, ".webp": true}

func restoreGameSave(ctx context.Context, scope Scope, rom Rom, version backupGameSave) (*GameSave, error) {
	content, err := openBackupFile(version.file)
	if err != nil {
		return nil, err
	}
	defer content.Close()
	// A game save is read twice, which a file in a zip can't be
	held, err := os.CreateTemp("", "retroassembly-backup-*")
	if err != nil {
		return nil, err
	}
	defer os.Remove(held.Name())
	defer held.Close()
	if _, err := io.Copy(held, content); err != nil {
		return nil, ErrNotSaveBackup
	}
	if _, err := held.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	fileType := version.save.FileType
	save := NewGameSave{Content: held, Core: version.save.Core, FileType: &fileType, Rom: rom.ID}
	if version.keepAt {
		save.SavedAt = version.save.CreatedAt
	}
	return CreateGameSave(ctx, scope, save)
}

func restoreState(ctx context.Context, scope Scope, rom Rom, snapshot backupState) (*State, error) {
	content, err := openBackupFile(snapshot.file)
	if err != nil {
		return nil, err
	}
	defer content.Close()
	state := NewState{
		Core: snapshot.state.Core, Rom: rom.ID, SavedAt: snapshot.state.CreatedAt, State: content,
		Thumbnail: strings.NewReader(""), Type: snapshot.state.Type,
	}
	if len(snapshot.state.CoreOptions) <= 32 {
		state.CoreOptions = snapshot.state.CoreOptions
	}
	if disc := snapshot.state.Disc; disc != nil && *disc >= 1 {
		state.Disc = disc
	}
	if snapshot.thumbnail != nil {
		picture, err := readBackupFile(snapshot.thumbnail)
		if err != nil {
			return nil, err
		}
		state.Thumbnail = bytes.NewReader(picture)
		if extension := path.Ext(snapshot.thumbnail.Name); thumbnailExtensions[extension] {
			state.ThumbnailExtension = extension
		}
	}
	return CreateState(ctx, scope, state)
}

// RestoreSaveBackup puts a backup's saves back on a game, as the player's own: whoever made the backup, and on
// whichever server. Nothing the player has is replaced or lost: see gameSavesToRestore and statesToRestore. A backup of
// a game for another console is refused, and one of a game with another file name waits for the player to confirm
func RestoreSaveBackup(ctx context.Context, scope Scope, input SaveBackupRestore) (*SaveBackupResult, error) {
	rom, err := FindRom(ctx, scope, input.Rom)
	if err != nil {
		return nil, err
	}
	files := map[string]*zip.File{}
	for _, file := range input.Archive.File {
		files[file.Name] = file
	}
	manifest, err := readBackupManifest(files)
	if err != nil {
		return nil, err
	}
	if manifest.Game.Platform != rom.Platform {
		return nil, errBackupOtherConsole
	}
	if manifest.Game.FileName != rom.FileName && !input.Confirmed {
		return &SaveBackupResult{OtherGame: &manifest.Game}, nil
	}

	gameSaves, err := gameSavesToRestore(ctx, scope, input, rom, manifest, files)
	if err != nil {
		return nil, err
	}
	states, err := statesToRestore(ctx, scope, input, rom, manifest, files)
	if err != nil {
		return nil, err
	}
	var size uint64
	for _, version := range gameSaves {
		size += version.file.UncompressedSize64
	}
	for _, snapshot := range states {
		size += snapshot.file.UncompressedSize64
		if snapshot.thumbnail != nil {
			if snapshot.thumbnail.UncompressedSize64 > maxBackupThumbnailSize {
				return nil, errBackupTooLarge
			}
			size += snapshot.thumbnail.UncompressedSize64
		}
	}
	if size > maxBackupSize {
		return nil, errBackupTooLarge
	}
	if err := CheckSavesQuota(ctx, &scope, input.Quota, int64(size)); err != nil {
		return nil, err
	}

	result := &SaveBackupResult{}
	latest := map[string]string{}
	changed := map[string]bool{}
	for _, version := range gameSaves {
		core := version.save.Core
		if _, seen := latest[core]; !seen {
			before, err := LatestGameSave(ctx, scope, core, rom.ID)
			if err != nil {
				return nil, err
			}
			latest[core] = ""
			if before != nil {
				latest[core] = before.ID
			}
		}
		saved, err := restoreGameSave(ctx, scope, rom, version)
		if err != nil {
			return nil, err
		}
		if saved.ID != latest[core] {
			latest[core], changed[core] = saved.ID, true
		}
	}
	result.GameSaves = len(changed)

	added := map[string]bool{}
	for _, snapshot := range states {
		state, err := restoreState(ctx, scope, rom, snapshot)
		if err != nil {
			return nil, err
		}
		added[state.ID] = true
	}
	// Past the newest few automatic snapshots, older ones were let go as they were added
	if len(added) > 0 {
		kept, err := GetStates(ctx, scope, StatesQuery{Rom: rom.ID, Type: "any"})
		if err != nil {
			return nil, err
		}
		for _, state := range kept {
			if added[state.ID] {
				result.States++
			}
		}
	}
	return result, nil
}
