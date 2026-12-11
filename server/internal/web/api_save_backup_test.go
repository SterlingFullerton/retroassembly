package web

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"retroassembly/server/internal/library"
)

// readBackup is a backup's manifest and its files' contents by their paths
func readBackup(t *testing.T, content []byte) (library.SaveBackupManifest, map[string]string) {
	t.Helper()
	archive, err := zip.NewReader(bytes.NewReader(content), int64(len(content)))
	if err != nil {
		t.Fatal(err)
	}
	var manifest library.SaveBackupManifest
	entries := map[string]string{}
	for _, entry := range archive.File {
		reader, err := entry.Open()
		if err != nil {
			t.Fatal(err)
		}
		body, err := io.ReadAll(reader)
		reader.Close()
		if err != nil {
			t.Fatal(err)
		}
		if entry.Name == "manifest.json" {
			if err := json.Unmarshal(body, &manifest); err != nil {
				t.Fatalf("%v: %s", err, body)
			}
			continue
		}
		entries[entry.Name] = string(body)
	}
	return manifest, entries
}

func (u *apiUser) sendGameSave(romID, core, content string) response {
	return u.multipart(http.MethodPost, "/api/v1/game_saves", map[string]string{"core": core, "rom": romID},
		map[string]uploadFile{"file": {content: []byte(content), name: "blob"}})
}

func TestSaveBackupDownload(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	added := player.addGame("Quest (USA).nes")
	path := "/api/v1/roms/" + added.ID + "/saves_backup"

	// A game without saves has nothing to back up
	player.expect(http.StatusNotFound, player.get(path))
	player.expect(http.StatusNotFound, player.get("/api/v1/roms/missing/saves_backup"))

	player.expect(http.StatusOK, player.sendGameSave(added.ID, "fceumm", "first"))
	player.expect(http.StatusOK, player.sendGameSave(added.ID, "fceumm", "second"))
	player.expect(http.StatusOK, player.sendGameSave(added.ID, "nestopia", "other emulator"))
	player.expect(http.StatusOK, player.saveState(added.ID, "manual", ""))
	player.expect(http.StatusOK, player.saveState(added.ID, "auto", ""))

	answer := player.get(path)
	player.expect(http.StatusOK, answer)
	if disposition := answer.header.Get("Content-Disposition"); !strings.Contains(disposition, "Quest (USA) saves ") {
		t.Fatalf("named %q", disposition)
	}
	manifest, entries := readBackup(t, answer.body)
	if manifest.Format != "retroassembly-saves" || manifest.Version != 1 || manifest.Game.FileName != "Quest (USA).nes" ||
		manifest.Game.Platform != "nes" {
		t.Fatalf("manifest: %+v", manifest)
	}
	// Every emulator's saves and their versions, each emulator's newest marked as the one in use
	if len(manifest.GameSaves) != 3 {
		t.Fatalf("game saves: %+v", manifest.GameSaves)
	}
	inUse := map[string]string{}
	for _, save := range manifest.GameSaves {
		content, found := entries[save.Path]
		if !found || int64(len(content)) != save.Size || save.FileType != "srm" || save.Sha1 == "" {
			t.Fatalf("game save %+v holds %q", save, content)
		}
		if save.InUse {
			inUse[save.Core] += content
		}
	}
	if inUse["fceumm"] != "second" || inUse["nestopia"] != "other emulator" {
		t.Fatalf("in use: %v", inUse)
	}
	if len(manifest.States) != 2 {
		t.Fatalf("states: %+v", manifest.States)
	}
	types := map[string]bool{}
	for _, state := range manifest.States {
		if entries[state.Path] != "state of "+added.ID || entries[state.ThumbnailPath] != "thumbnail" || state.Core != "fceumm" {
			t.Fatalf("state %+v holds %q and %q", state, entries[state.Path], entries[state.ThumbnailPath])
		}
		types[state.Type] = true
	}
	if !types["manual"] || !types["auto"] {
		t.Fatalf("types: %v", types)
	}

	// Without its snapshots when asked
	manifest, entries = readBackup(t, player.expect(http.StatusOK, player.get(path+"?states=0")))
	if len(manifest.States) != 0 || len(manifest.GameSaves) != 3 || len(entries) != 3 {
		t.Fatalf("without snapshots: %+v, %d files", manifest, len(entries))
	}

	// Another player has the game but none of these saves
	other.expect(http.StatusNotFound, other.get(path))
	api.browser(t).expect(http.StatusUnauthorized, api.browser(t).get(path))
}

// makeBackup is a backup with this manifest and these files
func makeBackup(t *testing.T, manifest any, entries map[string]string) []byte {
	t.Helper()
	var content bytes.Buffer
	archive := zip.NewWriter(&content)
	body, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	all := map[string]string{"manifest.json": string(body)}
	for name, entry := range entries {
		all[name] = entry
	}
	for name, entry := range all {
		writer, err := archive.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := writer.Write([]byte(entry)); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return content.Bytes()
}

type backupResult struct {
	GameSaves int `json:"gameSaves"`
	States    int `json:"states"`
	OtherGame *struct {
		FileName string `json:"fileName"`
	} `json:"otherGame"`
}

func (u *apiUser) restoreBackup(romID string, backup []byte, confirm bool) response {
	fields := map[string]string{}
	if confirm {
		fields["confirm"] = "true"
	}
	return u.multipart(http.MethodPost, "/api/v1/roms/"+romID+"/saves_backup", fields,
		map[string]uploadFile{"file": {content: backup, name: "backup.zip"}})
}

type savedAt struct {
	CreatedAt string `json:"createdAt"`
	FileID    string `json:"fileId"`
	ID        string `json:"id"`
	Type      string `json:"type"`
}

func (u *apiUser) listSaves(romID, core string) []savedAt {
	var saves []savedAt
	u.expectJSON(http.StatusOK, &saves, u.get("/api/v1/game_saves?core="+core+"&rom="+romID))
	return saves
}

func (u *apiUser) listStates(romID string) []savedAt {
	var states []savedAt
	for _, stateType := range []string{"manual", "auto"} {
		var some []savedAt
		u.expectJSON(http.StatusOK, &some, u.get("/api/v1/roms/"+romID+"/states?type="+stateType))
		states = append(states, some...)
	}
	return states
}

func TestSaveBackupRestore(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	added := player.addGame("Quest (USA).nes")
	player.expect(http.StatusOK, player.sendGameSave(added.ID, "fceumm", "first"))
	player.expect(http.StatusOK, player.sendGameSave(added.ID, "fceumm", "second"))
	player.expect(http.StatusOK, player.sendGameSave(added.ID, "nestopia", "other emulator"))
	player.expect(http.StatusOK, player.saveState(added.ID, "manual", ""))
	player.expect(http.StatusOK, player.saveState(added.ID, "auto", ""))
	backup := player.expect(http.StatusOK, player.get("/api/v1/roms/"+added.ID+"/saves_backup"))

	// Put back on itself, there's nothing the player doesn't have
	var result backupResult
	player.expectJSON(http.StatusOK, &result, player.restoreBackup(added.ID, backup, false))
	if result.GameSaves != 0 || result.States != 0 || len(player.listSaves(added.ID, "fceumm")) != 2 || len(player.listStates(added.ID)) != 2 {
		t.Fatalf("put back on itself: %+v", result)
	}

	// Another account, with no saves of the game, gets them as they were: every version, at the times they were made
	other.expectJSON(http.StatusOK, &result, other.restoreBackup(added.ID, backup, false))
	if result.GameSaves != 2 || result.States != 2 || result.OtherGame != nil {
		t.Fatalf("put back for another account: %+v", result)
	}
	mine, theirs := player.listSaves(added.ID, "fceumm"), other.listSaves(added.ID, "fceumm")
	if len(theirs) != 2 || theirs[0].CreatedAt != mine[0].CreatedAt || theirs[1].CreatedAt != mine[1].CreatedAt {
		t.Fatalf("their versions: %+v, the backup's: %+v", theirs, mine)
	}
	if body := other.expect(http.StatusOK, other.get("/api/v1/files/"+theirs[0].FileID)); string(body) != "second" {
		t.Fatalf("their save in use: %q", body)
	}
	if !strings.HasPrefix(theirs[0].FileID, "game-saves/"+other.id+"/") || len(other.listSaves(added.ID, "nestopia")) != 1 {
		t.Fatalf("kept as %s", theirs[0].FileID)
	}
	myStates, theirStates := player.listStates(added.ID), other.listStates(added.ID)
	if len(theirStates) != 2 || theirStates[0].CreatedAt != myStates[0].CreatedAt || theirStates[0].Type != "manual" ||
		theirStates[1].CreatedAt != myStates[1].CreatedAt || theirStates[1].Type != "auto" {
		t.Fatalf("their snapshots: %+v, the backup's: %+v", theirStates, myStates)
	}
	if body := other.expect(http.StatusOK, other.get("/api/v1/files/"+theirStates[0].FileID)); string(body) != "state of "+added.ID {
		t.Fatalf("their snapshot: %q", body)
	}
	other.expectJSON(http.StatusOK, &result, other.restoreBackup(added.ID, backup, false))
	if result.GameSaves != 0 || result.States != 0 {
		t.Fatalf("put back again: %+v", result)
	}

	// With a save of their own since, the backup's becomes the one in use and theirs stays among the earlier versions;
	// a snapshot they deleted comes back
	other.expect(http.StatusOK, other.sendGameSave(added.ID, "fceumm", "played on"))
	other.expect(http.StatusOK, other.send(http.MethodDelete, "/api/v1/states/"+theirStates[0].ID, "", nil))
	other.expectJSON(http.StatusOK, &result, other.restoreBackup(added.ID, backup, false))
	if result.GameSaves != 1 || result.States != 1 {
		t.Fatalf("put back over their own: %+v", result)
	}
	theirs = other.listSaves(added.ID, "fceumm")
	if len(theirs) != 4 {
		t.Fatalf("their versions: %+v", theirs)
	}
	for index, want := range []string{"second", "played on", "second", "first"} {
		if body := other.expect(http.StatusOK, other.get("/api/v1/files/"+theirs[index].FileID)); string(body) != want {
			t.Fatalf("version %d: %q, want %q", index, body, want)
		}
	}
	if len(other.listStates(added.ID)) != 2 {
		t.Fatalf("their snapshots: %+v", other.listStates(added.ID))
	}

	api.browser(t).expect(http.StatusUnauthorized, api.browser(t).restoreBackup(added.ID, backup, false))
	player.expect(http.StatusNotFound, player.restoreBackup("missing", backup, false))
}

func TestSaveBackupRestoreChecks(t *testing.T) {
	// About 1,000 bytes
	t.Setenv("SAVES_QUOTA_GB", "0.000001")
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")
	admin.expect(http.StatusOK, admin.form(http.MethodPatch, "/api/v1/users/"+player.id, url.Values{"role": {"player"}}))
	added := admin.addGame("Quest (USA).nes")
	manifest := func(platform, fileName string) map[string]any {
		return map[string]any{
			"format": "retroassembly-saves", "version": 1,
			"game": map[string]string{"fileName": fileName, "platform": platform, "title": "Quest"},
			"gameSaves": []map[string]any{
				{"core": "fceumm", "createdAt": "2020-01-02T03:04:05.678Z", "fileType": "srm", "inUse": true, "path": "a.srm"},
				// Of an emulator the app doesn't run, of a kind no emulator names, and of a file that isn't there
				{"core": "a1", "fileType": "srm", "inUse": true, "path": "a.srm"},
				{"core": "nestopia", "fileType": "../x", "inUse": true, "path": "a.srm"},
				{"core": "nestopia", "fileType": "srm", "inUse": true, "path": "missing.srm"},
			},
			"states": []map[string]any{
				{"core": "fceumm", "createdAt": "2020-01-02T03:04:05.678Z", "path": "a.state", "type": "manual"},
				{"core": "fceumm", "createdAt": "2020-01-02T03:04:06Z", "path": "a.state", "type": "sometimes"},
			},
		}
	}
	entries := map[string]string{"a.srm": "save", "a.state": "state"}
	var result backupResult

	// Not a zip, a zip that's no backup, and a backup of another kind
	player.expect(http.StatusBadRequest, player.restoreBackup(added.ID, []byte("save"), false))
	player.expect(http.StatusBadRequest, player.restoreBackup(added.ID, makeBackup(t, map[string]string{}, nil), false))
	player.expect(http.StatusBadRequest, player.multipart(http.MethodPost, "/api/v1/roms/"+added.ID+"/saves_backup", nil, nil))
	// A backup of a game for another console is never put back
	player.expect(http.StatusBadRequest, player.restoreBackup(added.ID, makeBackup(t, manifest("snes", "Quest (USA).nes"), entries), true))

	// One of a game with another file name is put back only once the player has confirmed
	renamed := makeBackup(t, manifest("nes", "Quest (Europe).nes"), entries)
	player.expectJSON(http.StatusOK, &result, player.restoreBackup(added.ID, renamed, false))
	if result.OtherGame == nil || result.OtherGame.FileName != "Quest (Europe).nes" || len(player.listSaves(added.ID, "fceumm")) != 0 {
		t.Fatalf("of another game: %+v", result)
	}
	result = backupResult{}
	player.expectJSON(http.StatusOK, &result, player.restoreBackup(added.ID, renamed, true))
	if result.GameSaves != 1 || result.States != 1 || result.OtherGame != nil {
		t.Fatalf("of another game, confirmed: %+v", result)
	}
	saves, states := player.listSaves(added.ID, "fceumm"), player.listStates(added.ID)
	if len(saves) != 1 || saves[0].CreatedAt != "2020-01-02T03:04:05.678Z" || len(states) != 1 ||
		states[0].CreatedAt != "2020-01-02T03:04:05.678Z" || len(player.listSaves(added.ID, "nestopia")) != 0 {
		t.Fatalf("saves: %+v, snapshots: %+v", saves, states)
	}
	if api.count(t, `SELECT COUNT(*) FROM game_saves WHERE core = 'a1'`) != 0 {
		t.Fatal("a save of an unknown emulator was kept")
	}

	// A backup that would take the player's saves past their quota is refused whole; an admin has no limit
	large := map[string]string{"a.srm": strings.Repeat("s", 600), "a.state": strings.Repeat("t", 600)}
	player.expect(http.StatusInsufficientStorage, player.restoreBackup(added.ID, makeBackup(t, manifest("nes", "Quest (USA).nes"), large), false))
	if len(player.listSaves(added.ID, "fceumm")) != 1 || len(player.listStates(added.ID)) != 1 {
		t.Fatal("part of a refused backup was kept")
	}
	admin.expectJSON(http.StatusOK, &result, admin.restoreBackup(added.ID, makeBackup(t, manifest("nes", "Quest (USA).nes"), large), false))
	if result.GameSaves != 1 || result.States != 1 {
		t.Fatalf("an admin's: %+v", result)
	}
}

type libraryBackupResult struct {
	Games         int                      `json:"games"`
	GameSaves     int                      `json:"gameSaves"`
	States        int                      `json:"states"`
	NotFound      int                      `json:"notFound"`
	NotFoundGames []library.SaveBackupGame `json:"notFoundGames"`
	Backup        string                   `json:"backup"`
	Part          int                      `json:"part"`
	Parts         int                      `json:"parts"`
}

func (u *apiUser) restoreLibraryBackup(backup []byte) response {
	return u.multipart(http.MethodPost, "/api/v1/saves_backup", nil,
		map[string]uploadFile{"file": {content: backup, name: "backup.zip"}})
}

// zipOf is a zip of files by their names
func zipOf(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var content bytes.Buffer
	archive := zip.NewWriter(&content)
	for name, body := range files {
		entry, err := archive.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return content.Bytes()
}

// unzipped is a zip's files by their names
func unzipped(t *testing.T, content []byte) map[string]string {
	t.Helper()
	archive, err := zip.NewReader(bytes.NewReader(content), int64(len(content)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for _, entry := range archive.File {
		reader, err := entry.Open()
		if err != nil {
			t.Fatal(err)
		}
		body, err := io.ReadAll(reader)
		reader.Close()
		if err != nil {
			t.Fatal(err)
		}
		files[entry.Name] = string(body)
	}
	return files
}

// backupOf is a game's backup with the game named otherwise: by another file name and, when one is given, another file
func backupOf(t *testing.T, backup []byte, fileName string, file *string) []byte {
	t.Helper()
	files := unzipped(t, backup)
	var manifest map[string]any
	if err := json.Unmarshal([]byte(files["manifest.json"]), &manifest); err != nil {
		t.Fatal(err)
	}
	game := manifest["game"].(map[string]any)
	if game["file"] == nil || game["file"] == "" {
		t.Fatalf("the backup names no file: %v", game)
	}
	game["fileName"] = fileName
	if file != nil {
		game["file"] = *file
	}
	body, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	files["manifest.json"] = string(body)
	return zipOf(t, files)
}

func TestLibrarySaveBackup(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	third := api.register(t, "third")
	quest := player.addGame("Quest (USA).nes")
	racer := player.addGame("Racer (USA).nes")
	player.addGame("Untouched (USA).nes")

	// A player without saves has nothing to back up
	player.expect(http.StatusNotFound, player.get("/api/v1/saves_backup"))

	player.expect(http.StatusOK, player.sendGameSave(quest.ID, "fceumm", "quest save"))
	player.expect(http.StatusOK, player.saveState(racer.ID, "manual", ""))
	other.expect(http.StatusNotFound, other.get("/api/v1/saves_backup"))

	answer := player.get("/api/v1/saves_backup")
	backup := player.expect(http.StatusOK, answer)
	if disposition := answer.header.Get("Content-Disposition"); !strings.Contains(disposition, "RetroAssembly saves ") {
		t.Fatalf("named %q", disposition)
	}
	archive, err := zip.NewReader(bytes.NewReader(backup), int64(len(backup)))
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}
	var manifest library.LibrarySaveBackupManifest
	for _, entry := range archive.File {
		names[entry.Name] = true
		if entry.Name == "manifest.json" {
			reader, _ := entry.Open()
			body, _ := io.ReadAll(reader)
			reader.Close()
			if err := json.Unmarshal(body, &manifest); err != nil {
				t.Fatalf("%v: %s", err, body)
			}
		}
	}
	// A folder for each game with saves, in the order of their names, and none for a game without
	if manifest.Format != "retroassembly-library-saves" || len(manifest.Games) != 2 ||
		manifest.Games[0].Game.FileName != "Quest (USA).nes" || manifest.Games[0].Path != "games/1" ||
		manifest.Games[1].Game.FileName != "Racer (USA).nes" || manifest.Games[1].Path != "games/2" {
		t.Fatalf("manifest: %+v", manifest)
	}
	for _, name := range []string{"games/1/manifest.json", "games/1/game-saves/fceumm/1.srm", "games/2/manifest.json", "games/2/states/1.state"} {
		if !names[name] {
			t.Fatalf("no %s among %v", name, names)
		}
	}

	var asked struct {
		Backup string `json:"backup"`
		Games  int    `json:"games"`
		Parts  []struct {
			Games int   `json:"games"`
			Size  int64 `json:"size"`
		} `json:"parts"`
	}
	player.expectJSON(http.StatusOK, &asked, player.get("/api/v1/saves_backup?check=1"))
	if asked.Backup == "" || asked.Games != 2 || len(asked.Parts) != 1 || asked.Parts[0].Games != 2 ||
		asked.Parts[0].Size != int64(len("quest save")+len("state of "+racer.ID)+len("thumbnail")) {
		t.Fatalf("asked how many: %+v", asked)
	}
	other.expect(http.StatusNotFound, other.get("/api/v1/saves_backup?check=1"))

	// Without the snapshots, a game with only snapshots is left out
	smaller := player.expect(http.StatusOK, player.get("/api/v1/saves_backup?states=0"))
	archive, err = zip.NewReader(bytes.NewReader(smaller), int64(len(smaller)))
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range archive.File {
		if strings.Contains(entry.Name, "states/") || strings.HasPrefix(entry.Name, "games/2/") {
			t.Fatalf("holds %s", entry.Name)
		}
	}

	// Put back where it was made, there's nothing the player doesn't have
	var result libraryBackupResult
	player.expectJSON(http.StatusOK, &result, player.restoreLibraryBackup(backup))
	if result.Games != 0 || result.GameSaves != 0 || result.States != 0 || result.NotFound != 0 {
		t.Fatalf("put back on itself: %+v", result)
	}

	// Another account gets each game's saves on the game of the same name
	other.expectJSON(http.StatusOK, &result, other.restoreLibraryBackup(backup))
	if result.Games != 2 || result.GameSaves != 1 || result.States != 1 || result.NotFound != 0 {
		t.Fatalf("put back for another account: %+v", result)
	}
	theirs := other.listSaves(quest.ID, "fceumm")
	if len(theirs) != 1 || len(other.listStates(racer.ID)) != 1 || len(other.listStates(quest.ID)) != 0 {
		t.Fatalf("their saves: %+v", theirs)
	}
	if body := other.expect(http.StatusOK, other.get("/api/v1/files/"+theirs[0].FileID)); string(body) != "quest save" {
		t.Fatalf("their save: %q", body)
	}
	other.expectJSON(http.StatusOK, &result, other.restoreLibraryBackup(backup))
	if result.Games != 0 || result.GameSaves != 0 || result.States != 0 {
		t.Fatalf("put back again: %+v", result)
	}

	// A backup of the one game's saves is put back the same way
	single := player.expect(http.StatusOK, player.get("/api/v1/roms/"+quest.ID+"/saves_backup"))
	third.expectJSON(http.StatusOK, &result, third.restoreLibraryBackup(single))
	if result.Games != 1 || result.GameSaves != 1 || len(third.listSaves(quest.ID, "fceumm")) != 1 {
		t.Fatalf("one game's backup: %+v", result)
	}

	// The saves of a game that isn't in the library are left, and the game is named
	gone := zipOf(t, map[string]string{
		"manifest.json": `{"format":"retroassembly-library-saves","version":1,"games":[{"game":{"fileName":"Gone (USA).nes","platform":"nes","title":"Gone"},"path":"games/1"}]}`,
		"games/1/manifest.json": `{"format":"retroassembly-saves","version":1,"game":{"fileName":"Gone (USA).nes","platform":"nes","title":"Gone"},` +
			`"gameSaves":[{"core":"fceumm","createdAt":"2026-01-02T03:04:05Z","fileType":"sav","inUse":true,"path":"game-saves/fceumm/1.sav","sha1":"x","size":4}],"states":[]}`,
		"games/1/game-saves/fceumm/1.sav": "gone",
	})
	third.expectJSON(http.StatusOK, &result, third.restoreLibraryBackup(gone))
	if result.Games != 0 || result.NotFound != 1 || len(result.NotFoundGames) != 1 || result.NotFoundGames[0].Title != "Gone" {
		t.Fatalf("a game that isn't here: %+v", result)
	}

	// A backup names each game's file, which is named by its content
	if file := manifest.Games[0].Game.File; !strings.HasPrefix(file, "roms/nes/") {
		t.Fatalf("the game's file: %q", file)
	}
	// The game under another name where the backup was made is found by its file
	fourth := api.register(t, "fourth")
	fourth.expectJSON(http.StatusOK, &result, fourth.restoreLibraryBackup(backupOf(t, single, "quest-renamed.nes", nil)))
	if result.Games != 1 || result.NotFound != 0 || len(fourth.listSaves(quest.ID, "fceumm")) != 1 {
		t.Fatalf("a renamed game: %+v", result)
	}
	// On its own page, the same file under another name isn't another game
	var one backupResult
	fifth := api.register(t, "fifth")
	fifth.expectJSON(http.StatusOK, &one, fifth.restoreBackup(quest.ID, backupOf(t, single, "quest-renamed.nes", nil), false))
	if one.OtherGame != nil || one.GameSaves != 1 {
		t.Fatalf("a renamed game on its page: %+v", one)
	}
	// Another file with the game's name is found by the name, and a backup that names no file (an older one) likewise
	for index, file := range []string{"roms/nes/0000000000000000.nes", ""} {
		player := api.register(t, "byname"+strconv.Itoa(index))
		player.expectJSON(http.StatusOK, &result, player.restoreLibraryBackup(backupOf(t, single, "Quest (USA).nes", &file)))
		if result.Games != 1 || result.NotFound != 0 {
			t.Fatalf("found by name with %q: %+v", file, result)
		}
	}
	// Neither its file nor its name: left out
	elsewhere := "roms/nes/ffffffffffffffff.nes"
	fourth.expectJSON(http.StatusOK, &result, fourth.restoreLibraryBackup(backupOf(t, single, "elsewhere.nes", &elsewhere)))
	if result.Games != 0 || result.NotFound != 1 {
		t.Fatalf("neither file nor name: %+v", result)
	}

	// Files that aren't a backup
	third.expect(http.StatusBadRequest, third.restoreLibraryBackup([]byte("not a zip")))
	third.expect(http.StatusBadRequest, third.restoreLibraryBackup(zipOf(t, map[string]string{"manifest.json": `{"format":"other","version":1}`})))
	third.expect(http.StatusBadRequest, third.restoreLibraryBackup(zipOf(t, map[string]string{"readme.txt": "hello"})))
	api.browser(t).expect(http.StatusUnauthorized, api.browser(t).restoreLibraryBackup(backup))
	api.browser(t).expect(http.StatusUnauthorized, api.browser(t).get("/api/v1/saves_backup"))
}

func TestLibrarySaveBackupParts(t *testing.T) {
	// About 30 bytes of saves to a file
	t.Setenv("SAVES_BACKUP_PART_GB", "0.00000003")
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	games := []game{player.addGame("A (USA).nes"), player.addGame("B (USA).nes"), player.addGame("C (USA).nes")}
	// Twenty bytes each, but the last, which alone is more than a file holds
	player.expect(http.StatusOK, player.sendGameSave(games[0].ID, "fceumm", strings.Repeat("a", 20)))
	player.expect(http.StatusOK, player.sendGameSave(games[1].ID, "fceumm", strings.Repeat("b", 20)))
	player.expect(http.StatusOK, player.sendGameSave(games[2].ID, "fceumm", strings.Repeat("c", 50)))

	var check struct {
		Backup string `json:"backup"`
		Games  int    `json:"games"`
		Parts  []struct {
			Games int   `json:"games"`
			Size  int64 `json:"size"`
		} `json:"parts"`
	}
	player.expectJSON(http.StatusOK, &check, player.get("/api/v1/saves_backup?check=1"))
	if check.Games != 3 || len(check.Parts) != 3 || check.Parts[0].Size != 20 || check.Parts[2].Size != 50 {
		t.Fatalf("the files: %+v", check)
	}

	// Each file is a backup of its own, named for its place, and restored in any order
	var result libraryBackupResult
	for _, number := range []int{3, 1, 2} {
		answer := player.get("/api/v1/saves_backup?part=" + strconv.Itoa(number) + "&backup=" + check.Backup)
		part := player.expect(http.StatusOK, answer)
		if disposition := answer.header.Get("Content-Disposition"); !strings.Contains(disposition, "("+strconv.Itoa(number)+" of 3).zip") {
			t.Fatalf("named %q", disposition)
		}
		files := unzipped(t, part)
		if files["games/1/manifest.json"] == "" || files["games/2/manifest.json"] != "" {
			t.Fatalf("part %d holds %d files", number, len(files))
		}
		other.expectJSON(http.StatusOK, &result, other.restoreLibraryBackup(part))
		// The file says which of the backup's it is, for a restore of some to say which are missing
		if result.Games != 1 || result.GameSaves != 1 || result.Backup != check.Backup || result.Part != number || result.Parts != 3 {
			t.Fatalf("part %d put back: %+v", number, result)
		}
	}
	for _, added := range games {
		if len(other.listSaves(added.ID, "fceumm")) != 1 {
			t.Fatalf("no save of %s", added.ID)
		}
	}
	// An id that isn't one the server makes is left out
	var odd libraryBackupResult
	other.expectJSON(http.StatusOK, &odd, other.restoreLibraryBackup(player.expect(http.StatusOK, player.get("/api/v1/saves_backup?part=1&backup=a/b"))))
	if odd.Backup != "" || odd.Part != 1 || odd.Parts != 3 {
		t.Fatalf("an odd id: %+v", odd)
	}
	player.expect(http.StatusNotFound, player.get("/api/v1/saves_backup?part=4"))
	player.expect(http.StatusNotFound, player.get("/api/v1/saves_backup?part=x"))
}
