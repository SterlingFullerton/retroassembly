package web

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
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
