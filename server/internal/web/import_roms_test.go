package web

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Games already on the server are added as an upload would add them, as the library owner's, and moved into the games
// folder; a file that can't be added is left, and said so
func TestImportRoms(t *testing.T) {
	api := newAPI(t)
	owner := api.register(t, "owner")
	staging := t.TempDir()
	game := filepath.Join(staging, "Puzzle Game (USA).cso")
	if err := os.WriteFile(game, []byte("a compressed disc"), 0o644); err != nil {
		t.Fatal(err)
	}
	wrong := filepath.Join(staging, "Notes.txt")
	if err := os.WriteFile(wrong, []byte("not a game"), 0o644); err != nil {
		t.Fatal(err)
	}

	var results []ImportedRom
	err := api.server.ImportRoms(context.Background(), "psp", []string{game, wrong, filepath.Join(staging, "Gone.cso")},
		func(result ImportedRom) { results = append(results, result) })
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 3 || results[0].Err != nil || results[0].ID == "" {
		t.Fatalf("results %+v", results)
	}
	if results[1].Err == nil || !strings.Contains(results[1].Err.Error(), "not supported") || results[2].Err == nil {
		t.Fatalf("results %+v", results)
	}
	// Moved into the games folder, and the file that isn't a game left where it was
	if _, err := os.Stat(game); !os.IsNotExist(err) {
		t.Fatalf("still in the staging folder: %v", err)
	}
	if _, err := os.Stat(wrong); err != nil {
		t.Fatalf("the wrong file was moved: %v", err)
	}

	var fileID, fileName, platform, userID string
	if err := api.database.QueryRow(`SELECT file_id, file_name, platform, user_id FROM roms WHERE id = ?`, results[0].ID).
		Scan(&fileID, &fileName, &platform, &userID); err != nil {
		t.Fatal(err)
	}
	if fileName != "Puzzle Game (USA).cso" || platform != "psp" || userID != owner.id || !strings.HasPrefix(fileID, "roms/psp/") {
		t.Fatalf("rom %s %s %s %s", fileID, fileName, platform, userID)
	}
	// Played as any uploaded game is
	if content := owner.expect(200, owner.get("/api/v1/roms/"+results[0].ID+"/content")); string(content) != "a compressed disc" {
		t.Fatalf("content %q", content)
	}
	if _, err := os.Stat(filepath.Join(api.config.Directories.Roms, "psp", filepath.Base(fileID))); err != nil {
		t.Fatalf("not in the games folder: %v", err)
	}

	// The same content again, under another name: added, its file stored once, and the copy let go
	twin := filepath.Join(staging, "Puzzle Game (Europe).cso")
	if err := os.WriteFile(twin, []byte("a compressed disc"), 0o644); err != nil {
		t.Fatal(err)
	}
	var again []ImportedRom
	if err := api.server.ImportRoms(context.Background(), "psp", []string{twin}, func(result ImportedRom) {
		again = append(again, result)
	}); err != nil {
		t.Fatal(err)
	}
	if len(again) != 1 || again[0].Err != nil {
		t.Fatalf("again %+v", again)
	}
	if _, err := os.Stat(twin); !os.IsNotExist(err) {
		t.Fatalf("the copy was left in the staging folder: %v", err)
	}
	var twinFileID string
	if err := api.database.QueryRow(`SELECT file_id FROM roms WHERE id = ?`, again[0].ID).Scan(&twinFileID); err != nil || twinFileID != fileID {
		t.Fatalf("file %q, not the stored %q: %v", twinFileID, fileID, err)
	}

	if err := api.server.ImportRoms(context.Background(), "nope", []string{game}, func(ImportedRom) {}); err == nil {
		t.Fatal("an unknown platform was accepted")
	}
}
