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
	// The game's file as the server keeps it, which is named by its content: the same on any server that has the same
	// file, whatever the file is called there. Empty for a game read from the server's games folder, and in a backup
	// made before this was written
	File     string `json:"file,omitempty"`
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
	// The folder of the zip its files and manifest are written in: none for a backup of the one game
	folder  string
	rom     Rom
	states  []*State
	storage files.Storage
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
// unless they're left out. A game with none has nothing to back up. A game removed from the library still has the
// saves it had, and they're backed up the same
func FindSaveBackup(ctx context.Context, scope Scope, romID string, withStates bool) (*SaveBackup, error) {
	rom, _, err := findKeptRom(ctx, scope, romID)
	if err != nil {
		return nil, err
	}
	backup := &SaveBackup{rom: rom, storage: scope.Storage}
	if backup.gameSaves, err = allGameSaves(ctx, scope, rom.ID); err != nil {
		return nil, err
	}
	if withStates {
		if backup.states, err = statesOf(ctx, scope, StatesQuery{Rom: rom.ID, Type: "any"}); err != nil {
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
	name = path.Join(b.folder, name)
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

// Write writes the backup as a zip
func (b *SaveBackup) Write(w io.Writer) error {
	archive := zip.NewWriter(w)
	if err := b.writeInto(archive); err != nil {
		return err
	}
	return archive.Close()
}

// writeInto writes the backup's files into a zip, in its folder. The manifest comes last, so it lists only the files
// that were there to write
func (b *SaveBackup) writeInto(archive *zip.Writer) error {
	manifest := SaveBackupManifest{
		Format: saveBackupFormat, Version: saveBackupVersion, ExportedAt: time.Now().UTC().Truncate(time.Millisecond),
		Game:      backupGameOf(b.rom),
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

	return writeBackupManifest(archive, path.Join(b.folder, saveBackupManifest), manifest)
}

func writeBackupManifest(archive *zip.Writer, name string, manifest any) error {
	entry, err := archive.Create(name)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(entry)
	encoder.SetIndent("", "  ")
	return encoder.Encode(manifest)
}

// ErrNotSaveBackup refuses a file that isn't a backup of a game's saves, or one whose files aren't what its manifest
// says
var ErrNotSaveBackup = failure.New(http.StatusBadRequest, "This file isn't a saves backup")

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
	// The same file under another name is the same game
	sameFile := manifest.Game.File != "" && manifest.Game.File == backupGameOf(rom).File
	if manifest.Game.FileName != rom.FileName && !sameFile && !input.Confirmed {
		return &SaveBackupResult{OtherGame: &manifest.Game}, nil
	}
	return restoreBackupFiles(ctx, scope, input, rom, manifest, files)
}

// restoreBackupFiles puts back the saves a manifest lists, from the files beside it, on the game they're of
func restoreBackupFiles(ctx context.Context, scope Scope, input SaveBackupRestore, rom Rom, manifest *SaveBackupManifest,
	files map[string]*zip.File) (*SaveBackupResult, error) {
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

// A backup of all a player's saves: a zip with a folder for each game that has any, each as a backup of the one game
// is (see SaveBackupManifest), and a manifest.json that lists them. It's made in the settings, and put back there: each
// game's saves go to the game of the player's library with the same console and file name

const (
	librarySaveBackupFormat = "retroassembly-library-saves"
	// The most games a manifest may list
	maxBackupGames = 50000
	// How many of the games a backup's saves found no game for are named in the answer
	maxNotFoundNamed = 20
)

// LibrarySaveBackupManifest is the manifest.json of a backup of all a player's saves
type LibrarySaveBackupManifest struct {
	Format     string                   `json:"format"`
	Version    int                      `json:"version"`
	ExportedAt time.Time                `json:"exportedAt"`
	Games      []LibrarySaveBackupEntry `json:"games"`
	// For a backup that's downloaded as several files: what the files of one backup share, which of them this is,
	// counted from 1, and how many there are. A restore of some of them can then say which are missing
	Backup string `json:"backup,omitempty"`
	Part   int    `json:"part,omitempty"`
	Parts  int    `json:"parts,omitempty"`
}

// LibrarySaveBackupEntry is a game in a backup of all a player's saves, and the folder its saves are in
type LibrarySaveBackupEntry struct {
	Game SaveBackupGame `json:"game"`
	Path string         `json:"path"`
}

var errNoSavesAtAll = failure.New(http.StatusNotFound, "You have no saves to back up")

// LibrarySaveBackup is all a player's saves, found and ready to be written as a backup
type LibrarySaveBackup struct {
	// The backup's file name
	Name string

	games []*SaveBackup
	// The games of each file it's downloaded as: one, unless it's larger than a file may be
	parts [][]*SaveBackup
	// For one of several files: what they share, its number and how many there are
	id            string
	part, ofParts int
}

// LibrarySaveBackupPart is one of the files a backup is downloaded as
type LibrarySaveBackupPart struct {
	Games int `json:"games"`
	// The bytes of its saves, before they're compressed
	Size int64 `json:"size"`
}

// size is the bytes of the game's saves on the disk, before they're compressed
func (b *SaveBackup) size() int64 {
	var size int64
	ids := []string{}
	for _, save := range b.gameSaves {
		ids = append(ids, save.FileID)
	}
	for _, state := range b.states {
		ids = append(ids, state.FileID, state.ThumbnailFileID)
	}
	for _, id := range ids {
		if filePath, ok := b.storage.Path(id); ok && id != "" {
			if info, err := os.Stat(filePath); err == nil {
				size += info.Size()
			}
		}
	}
	return size
}

// split puts the games, in their order, into files of at most limit bytes of saves: 0 for one file. A game's saves
// are never split, so a game with more than the limit has a file to itself
func (b *LibrarySaveBackup) split(limit int64) {
	b.parts = [][]*SaveBackup{{}}
	var held int64
	for _, game := range b.games {
		size := game.size()
		last := len(b.parts) - 1
		if limit > 0 && len(b.parts[last]) > 0 && held+size > limit {
			b.parts = append(b.parts, nil)
			last++
			held = 0
		}
		b.parts[last] = append(b.parts[last], game)
		held += size
	}
}

// Parts is the files the backup is downloaded as
func (b *LibrarySaveBackup) Parts() []LibrarySaveBackupPart {
	parts := []LibrarySaveBackupPart{}
	for _, games := range b.parts {
		part := LibrarySaveBackupPart{Games: len(games)}
		for _, game := range games {
			part.Size += game.size()
		}
		parts = append(parts, part)
	}
	return parts
}

var errNoSuchBackupPart = failure.New(http.StatusNotFound, "This backup has no such part")

// Part is one of the backup's files, counted from 1: a backup of its own, which is restored like any other, in any
// order with the rest. Of several, it records its place and the id that's given, which its files share
func (b *LibrarySaveBackup) Part(number int, id string) (*LibrarySaveBackup, error) {
	if number < 1 || number > len(b.parts) {
		return nil, errNoSuchBackupPart
	}
	part := &LibrarySaveBackup{Name: b.Name, games: b.parts[number-1]}
	part.parts = [][]*SaveBackup{part.games}
	if len(b.parts) > 1 {
		part.id, part.part, part.ofParts = id, number, len(b.parts)
		part.Name = strings.TrimSuffix(b.Name, ".zip") + " (" + strconv.Itoa(number) + " of " + strconv.Itoa(len(b.parts)) + ").zip"
	}
	for index, game := range part.games {
		game.folder = path.Join("games", strconv.Itoa(index+1))
	}
	return part, nil
}

// FindLibrarySaveBackup is the player's own saves of every game, to back up, with their snapshots unless they're left
// out, in files of at most partLimit bytes of saves (see split). A player with none has nothing to back up
func FindLibrarySaveBackup(ctx context.Context, scope Scope, withStates bool, partLimit int64) (*LibrarySaveBackup, error) {
	query := `SELECT DISTINCT rom_id FROM game_saves WHERE user_id = ? AND status = ?`
	args := []any{scope.User.ID, db.StatusNormal}
	if withStates {
		query += ` UNION SELECT DISTINCT rom_id FROM states WHERE user_id = ? AND status = ?`
		args = append(args, scope.User.ID, db.StatusNormal)
	}
	rows, err := scope.Database.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	var roms []string
	for rows.Next() {
		var rom string
		if err := rows.Scan(&rom); err != nil {
			rows.Close()
			return nil, err
		}
		roms = append(roms, rom)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}

	backup := &LibrarySaveBackup{Name: "RetroAssembly saves " + time.Now().Format("2006-01-02") + ".zip"}
	for _, rom := range roms {
		game, err := FindSaveBackup(ctx, scope, rom, withStates)
		// Saves of a game that's left the library, or whose files are gone, are passed over
		if errors.Is(err, errRomNotFound) || errors.Is(err, errNoSavesToBackUp) {
			continue
		}
		if err != nil {
			return nil, err
		}
		backup.games = append(backup.games, game)
	}
	if len(backup.games) == 0 {
		return nil, errNoSavesAtAll
	}
	sort.SliceStable(backup.games, func(i, j int) bool {
		a, b := backup.games[i].rom, backup.games[j].rom
		if a.Platform != b.Platform {
			return a.Platform < b.Platform
		}
		return a.FileName < b.FileName
	})
	for index, game := range backup.games {
		game.folder = path.Join("games", strconv.Itoa(index+1))
	}
	backup.split(partLimit)
	return backup, nil
}

// Games is how many games the backup holds saves of
func (b *LibrarySaveBackup) Games() int {
	return len(b.games)
}

// Write writes the backup as a zip, each game's saves in its folder
func (b *LibrarySaveBackup) Write(w io.Writer) error {
	archive := zip.NewWriter(w)
	manifest := LibrarySaveBackupManifest{
		Format: librarySaveBackupFormat, Version: saveBackupVersion, ExportedAt: time.Now().UTC().Truncate(time.Millisecond),
		Games: []LibrarySaveBackupEntry{}, Backup: b.id, Part: b.part, Parts: b.ofParts,
	}
	for _, game := range b.games {
		if err := game.writeInto(archive); err != nil {
			return err
		}
		manifest.Games = append(manifest.Games, LibrarySaveBackupEntry{
			Game: backupGameOf(game.rom),
			Path: game.folder,
		})
	}
	if err := writeBackupManifest(archive, saveBackupManifest, manifest); err != nil {
		return err
	}
	return archive.Close()
}

// LibrarySaveBackupResult is what was put back from a backup of all a player's saves
type LibrarySaveBackupResult struct {
	// How many games had saves put back, and how many emulators' game saves and snapshots that was
	Games     int `json:"games"`
	GameSaves int `json:"gameSaves"`
	States    int `json:"states"`
	// How many of the backup's games aren't in the library, and the first few of them
	NotFound      int              `json:"notFound"`
	NotFoundGames []SaveBackupGame `json:"notFoundGames"`
	// For one of a backup's several files: what they share, which this was and how many there are
	Backup string `json:"backup,omitempty"`
	Part   int    `json:"part,omitempty"`
	Parts  int    `json:"parts,omitempty"`
}

func (r *LibrarySaveBackupResult) missed(game SaveBackupGame) {
	r.NotFound++
	if len(r.NotFoundGames) < maxNotFoundNamed {
		r.NotFoundGames = append(r.NotFoundGames, game)
	}
}

// restoreGameOf puts a game's saves back from the backup files in a folder, on the game of the library with its
// console and file name
func (r *LibrarySaveBackupResult) restoreGameOf(ctx context.Context, scope Scope, input SaveBackupRestore,
	files map[string]*zip.File) error {
	manifest, err := readBackupManifest(files)
	if err != nil {
		return err
	}
	id, err := findBackupGame(ctx, scope, manifest.Game)
	if err != nil {
		return err
	}
	if id == "" {
		r.missed(manifest.Game)
		return nil
	}
	rom, err := FindRom(ctx, scope, id)
	if err != nil {
		return err
	}
	restored, err := restoreBackupFiles(ctx, scope, input, rom, manifest, files)
	if err != nil {
		return err
	}
	if restored.GameSaves+restored.States > 0 {
		r.Games++
	}
	r.GameSaves += restored.GameSaves
	r.States += restored.States
	return nil
}

// backupGameOf is a game as a backup names it. Its file is given only when it's named by its content: an uploaded or
// scanned game's, under roms/
func backupGameOf(rom Rom) SaveBackupGame {
	game := SaveBackupGame{FileName: rom.FileName, Platform: rom.Platform, Title: rom.Title}
	if strings.HasPrefix(rom.FileID, "roms/") {
		game.File = rom.FileID
	}
	return game
}

// findBackupGame is the id of the game in the library that a backup's saves are of, or empty when it isn't there.
// The game with the same file is it, whatever it's called here: a save belongs to the exact game it was made in. When
// no game has that file, or several do, it's the one with the same console and file name. Nothing looser is tried:
// another version of the game, with a like title, often can't read the save
func findBackupGame(ctx context.Context, scope Scope, game SaveBackupGame) (string, error) {
	if strings.HasPrefix(game.File, "roms/") {
		rows, err := scope.Database.QueryContext(ctx, `SELECT id, file_name FROM roms
			WHERE file_id = ? AND platform = ? AND user_id = ? AND status = ? LIMIT 50`,
			game.File, game.Platform, scope.LibraryOwnerID, db.StatusNormal)
		if err != nil {
			return "", err
		}
		defer rows.Close()
		var ids []string
		for rows.Next() {
			var id, fileName string
			if err := rows.Scan(&id, &fileName); err != nil {
				return "", err
			}
			if fileName == game.FileName {
				return id, nil
			}
			ids = append(ids, id)
		}
		if err := rows.Err(); err != nil {
			return "", err
		}
		if len(ids) == 1 {
			return ids[0], nil
		}
	}
	return FindRomByFile(ctx, scope, game.Platform, game.FileName)
}

// RestoreLibrarySaveBackup puts a backup's saves back on the games of the player's library, as the player's own:
// whoever made the backup, and on whichever server. Each game's saves go to the game with the same file, or the same console and
// file name (see findBackupGame), and nothing the player has is replaced or lost (see RestoreSaveBackup). The saves of a game that isn't in the
// library are left, and counted. A backup of one game's saves is put back the same way
func RestoreLibrarySaveBackup(ctx context.Context, scope Scope, input SaveBackupRestore) (*LibrarySaveBackupResult, error) {
	files := map[string]*zip.File{}
	for _, file := range input.Archive.File {
		files[file.Name] = file
	}
	root := files[saveBackupManifest]
	if root == nil || root.UncompressedSize64 > maxBackupManifestSize {
		return nil, ErrNotSaveBackup
	}
	body, err := readBackupFile(root)
	if err != nil {
		return nil, err
	}
	var manifest LibrarySaveBackupManifest
	if json.Unmarshal(body, &manifest) != nil || manifest.Version != saveBackupVersion {
		return nil, ErrNotSaveBackup
	}
	result := &LibrarySaveBackupResult{NotFoundGames: []SaveBackupGame{}}
	switch manifest.Format {
	case saveBackupFormat:
		return result, result.restoreGameOf(ctx, scope, input, files)
	case librarySaveBackupFormat:
	default:
		return nil, ErrNotSaveBackup
	}
	if len(manifest.Games) > maxBackupGames {
		return nil, errBackupTooLarge
	}
	if manifest.Parts > 1 && manifest.Part >= 1 && manifest.Part <= manifest.Parts && len(manifest.Backup) <= 64 {
		result.Backup, result.Part, result.Parts = manifest.Backup, manifest.Part, manifest.Parts
	}
	// Each folder's files, by their names in it
	folders := map[string]map[string]*zip.File{}
	for name, file := range files {
		folder, rest := path.Split(name)
		for folder != "" {
			folder = strings.TrimSuffix(folder, "/")
			if folders[folder] == nil {
				folders[folder] = map[string]*zip.File{}
			}
			folders[folder][rest] = file
			parent, last := path.Split(folder)
			folder, rest = parent, path.Join(last, rest)
		}
	}
	for _, game := range manifest.Games {
		inFolder := folders[strings.TrimSuffix(game.Path, "/")]
		if inFolder == nil {
			continue
		}
		if err := result.restoreGameOf(ctx, scope, input, inFolder); err != nil {
			return nil, err
		}
	}
	return result, nil
}
