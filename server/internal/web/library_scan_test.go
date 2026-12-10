package web

import (
	"bytes"
	"context"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"retroassembly/server/internal/config"
	"retroassembly/server/internal/files"
)

// writeLibrary makes a games folder: path to content
func writeLibrary(t *testing.T, folder string, contents map[string]string) {
	t.Helper()
	for relative, content := range contents {
		filePath := filepath.Join(folder, filepath.FromSlash(relative))
		if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filePath, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func fileURL(id string) string {
	return "/api/v1/files/" + url.PathEscape(id)
}

func TestLibraryScan(t *testing.T) {
	folder := t.TempDir()
	t.Setenv("LIBRARY_DIR", folder)
	contents := map[string]string{
		"NES/Quest (USA).nes":           "NES\x1aquest",
		"NES/notes.txt":                 "not a game",
		"PlayStation/Saga (Disc 1).chd": "disc one",
		"PlayStation/Saga (Disc 2).chd": "disc two",
		"bios/psx/scph5501.bin":         "a bios",
		"misc/Pocket.gb":                "which console?",
		".hidden/Secret.nes":            "NES\x1asecret",
	}
	writeLibrary(t, folder, contents)
	api := newAPI(t)
	owner := api.register(t, "owner")
	player := api.register(t, "player")

	report, err := api.server.ScanLibrary(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if report.AddedCount != 3 || report.BiosCount != 1 || report.MissingCount != 0 || report.Known != 0 {
		t.Fatalf("report %+v", report)
	}
	if report.SkippedCount != 1 || report.Skipped[0].Path != "misc/Pocket.gb" || report.Skipped[0].Reason != "console" {
		t.Fatalf("skipped %+v", report.Skipped)
	}

	// The folder is as it was: nothing moved, renamed or added
	for relative, content := range contents {
		got, err := os.ReadFile(filepath.Join(folder, filepath.FromSlash(relative)))
		if err != nil || string(got) != content {
			t.Fatalf("%s changed: %q %v", relative, got, err)
		}
	}
	entries, _ := os.ReadDir(filepath.Join(folder, "NES"))
	if len(entries) != 2 {
		t.Fatalf("the NES folder has %d files", len(entries))
	}

	// The games are the owner's, found where they are, and everyone signed in reads them
	var found struct {
		Roms []game `json:"roms"`
	}
	player.expectJSON(http.StatusOK, &found, player.get("/api/v1/roms/search?query=Quest"))
	if len(found.Roms) != 1 || found.Roms[0].FileID != "library/NES/Quest (USA).nes" || found.Roms[0].Platform != "nes" {
		t.Fatalf("found %+v", found.Roms)
	}
	quest := found.Roms[0]
	if body := player.expect(http.StatusOK, player.get(fileURL(quest.FileID))); string(body) != contents["NES/Quest (USA).nes"] {
		t.Fatalf("read %q", body)
	}
	if body := player.expect(http.StatusOK, player.get("/api/v1/roms/"+quest.ID+"/content")); !bytes.Equal(body, []byte(contents["NES/Quest (USA).nes"])) {
		t.Fatalf("content %q", body)
	}
	// The two discs are one game
	if api.count(t, `SELECT count(DISTINCT disc_group) FROM roms WHERE platform = 'psx' AND disc_group IS NOT NULL`) != 1 {
		t.Fatal("the discs weren't grouped")
	}
	// The BIOS file is the owner's, which the player sharing the library reads too
	if !strings.Contains(string(owner.expect(http.StatusOK, owner.get("/api/v1/preference"))), "library/bios/psx/scph5501.bin") {
		t.Fatal("the BIOS file isn't in the owner's settings")
	}
	player.expect(http.StatusOK, player.get(fileURL("library/bios/psx/scph5501.bin")))
	// A file of the folder that isn't the library's isn't read
	player.expect(http.StatusNotFound, player.get(fileURL("library/NES/notes.txt")))

	// Scanned again, nothing's added twice
	report, err = api.server.ScanLibrary(context.Background())
	if err != nil || report.AddedCount != 0 || report.Known != 3 || report.BiosCount != 0 {
		t.Fatalf("again: %+v %v", report, err)
	}

	// Deleted, a game leaves the library but its file stays, and a later scan leaves it out
	owner.expect(http.StatusOK, owner.send(http.MethodDelete, "/api/v1/roms/"+quest.ID, "", nil))
	if _, err := os.Stat(filepath.Join(folder, "NES", "Quest (USA).nes")); err != nil {
		t.Fatalf("the deleted game's file is gone: %v", err)
	}
	report, err = api.server.ScanLibrary(context.Background())
	if err != nil || report.AddedCount != 0 {
		t.Fatalf("after the delete: %+v %v", report, err)
	}
	if api.count(t, `SELECT count(*) FROM roms WHERE file_id = 'library/NES/Quest (USA).nes' AND status = 1`) != 0 {
		t.Fatal("the deleted game came back")
	}

	// A file gone from the folder: its game stays, and the scan says so
	if err := os.Remove(filepath.Join(folder, "PlayStation", "Saga (Disc 2).chd")); err != nil {
		t.Fatal(err)
	}
	report, err = api.server.ScanLibrary(context.Background())
	if err != nil || report.MissingCount != 1 || report.Missing[0].Path != "PlayStation/Saga (Disc 2).chd" {
		t.Fatalf("missing: %+v %v", report, err)
	}
	if api.count(t, `SELECT count(*) FROM roms WHERE platform = 'psx' AND status = 1`) != 2 {
		t.Fatal("the missing disc's game was taken out")
	}
}

func TestLibraryScanLeavesUploadedGamesAlone(t *testing.T) {
	folder := t.TempDir()
	t.Setenv("LIBRARY_DIR", folder)
	api := newAPI(t)
	owner := api.register(t, "owner")
	uploaded := owner.addGame("Quest (USA).nes")
	writeLibrary(t, folder, map[string]string{"NES/Quest (USA).nes": "NES\x1aanother copy"})
	report, err := api.server.ScanLibrary(context.Background())
	if err != nil || report.AddedCount != 0 || report.SkippedCount != 1 || report.Skipped[0].Reason != "duplicate" {
		t.Fatalf("report %+v %v", report, err)
	}
	var fileID string
	if err := api.database.QueryRow(`SELECT file_id FROM roms WHERE id = ?`, uploaded.ID).Scan(&fileID); err != nil || fileID != uploaded.FileID {
		t.Fatalf("the uploaded game's file is now %q", fileID)
	}
}

func TestLibraryScanIsForAdmins(t *testing.T) {
	folder := t.TempDir()
	t.Setenv("LIBRARY_DIR", folder)
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")
	player.expect(http.StatusForbidden, player.send(http.MethodPost, "/api/v1/library/scan", "", nil))
	player.expect(http.StatusForbidden, player.get("/api/v1/library/scan"))
	admin.expect(http.StatusAccepted, admin.send(http.MethodPost, "/api/v1/library/scan", "", nil))
	var status struct {
		Folder  bool `json:"folder"`
		Running bool `json:"running"`
	}
	admin.expectJSON(http.StatusOK, &status, admin.get("/api/v1/library/scan"))
	if !status.Folder {
		t.Fatalf("status %+v", status)
	}
}

func TestLibraryScanWithoutAFolder(t *testing.T) {
	t.Setenv("LIBRARY_DIR", "")
	api := newAPI(t)
	admin := api.register(t, "admin")
	admin.expect(http.StatusUnprocessableEntity, admin.send(http.MethodPost, "/api/v1/library/scan", "", nil))
	// Nothing outside the storage folders is read as the folder's
	admin.expect(http.StatusNotFound, admin.get(fileURL("library/NES/Quest.nes")))
}

func TestFolderFilesAreNeverWritten(t *testing.T) {
	folder := t.TempDir()
	writeLibrary(t, folder, map[string]string{"NES/Quest.nes": "x"})
	storage := files.Storage{Path: func(id string) (string, bool) {
		return filepath.Join(folder, strings.TrimPrefix(id, "library/")), true
	}}
	if err := storage.Delete("library/NES/Quest.nes"); err == nil {
		t.Fatal("deleted")
	}
	if err := storage.Put("library/NES/Quest.nes", strings.NewReader("y")); err == nil {
		t.Fatal("written")
	}
	if err := storage.DeleteFolder("library/NES"); err == nil {
		t.Fatal("folder deleted")
	}
	if got, _ := os.ReadFile(filepath.Join(folder, "NES", "Quest.nes")); string(got) != "x" {
		t.Fatalf("changed: %q", got)
	}
}

// A PSP disc in the folder isn't compressed, as uploaded ones are when the server starts: no CSO is written beside it,
// the game keeps it, and it isn't removed
func TestFolderPSPDiscsAreNotCompressed(t *testing.T) {
	folder := t.TempDir()
	t.Setenv("LIBRARY_DIR", folder)
	disc := string(bytes.Repeat([]byte{0}, 4<<20))
	writeLibrary(t, folder, map[string]string{"psp/Disc (USA).iso": disc})
	api := newAPI(t)
	api.register(t, "owner")
	if report, err := api.server.ScanLibrary(context.Background()); err != nil || report.AddedCount != 1 {
		t.Fatalf("scan %+v %v", report, err)
	}
	if err := api.server.compressor.CompressAll(); err != nil {
		t.Fatal(err)
	}
	<-api.server.compressor.Compress("library/psp/Disc (USA).iso")
	entries, err := os.ReadDir(filepath.Join(folder, "psp"))
	if err != nil || len(entries) != 1 || entries[0].Name() != "Disc (USA).iso" {
		t.Fatalf("the psp folder holds %v (%v)", entries, err)
	}
	if got, _ := os.ReadFile(filepath.Join(folder, "psp", "Disc (USA).iso")); string(got) != disc {
		t.Fatal("the disc changed")
	}
	var fileID string
	if err := api.server.database.QueryRow(`SELECT file_id FROM roms`).Scan(&fileID); err != nil ||
		fileID != "library/psp/Disc (USA).iso" {
		t.Fatalf("the game's file is %q (%v)", fileID, err)
	}
}

// A games folder that is, is in, or holds one of the app's own folders isn't scanned: the uploads there would be added
// again as games named by their digests
func TestLibraryScanRefusesTheAppsOwnFolders(t *testing.T) {
	for name, layout := range map[string]func(roms string) string{
		"the same folder": func(roms string) string { return roms },
		"inside it":       func(roms string) string { return filepath.Join(roms, "nes") },
		"around it":       func(roms string) string { return filepath.Dir(roms) },
	} {
		t.Run(name, func(t *testing.T) {
			roms := filepath.Join(t.TempDir(), "roms")
			writeLibrary(t, roms, map[string]string{"nes/003b73eefb8ccc7b.nes": "NES\x1aup"})
			t.Setenv("ROMS_DIR", roms)
			t.Setenv("LIBRARY_DIR", layout(roms))
			api := newAPI(t)
			api.register(t, "owner")
			report, err := api.server.ScanLibrary(context.Background())
			if err == nil || !strings.Contains(report.Error, "overlaps ROMS_DIR") || report.AddedCount != 0 {
				t.Fatalf("report %+v, %v", report, err)
			}
			var count int
			api.server.database.QueryRow(`SELECT count(*) FROM roms`).Scan(&count)
			if count != 0 {
				t.Fatalf("%d games added", count)
			}
		})
	}
	// Holding the data folder is refused; a folder of its own inside it, beside the database, is fine
	data := t.TempDir()
	t.Setenv("DATA_DIR", data)
	t.Setenv("STORAGE_DIR", filepath.Join(data, "storage"))
	t.Setenv("ROMS_DIR", "")
	for library, refused := range map[string]bool{filepath.Dir(data): true, filepath.Join(data, "library"): false} {
		t.Setenv("LIBRARY_DIR", library)
		if setting, _ := config.Load().Directories.LibraryOverlap(); (setting != "") != refused {
			t.Fatalf("%s: overlaps %q", library, setting)
		}
	}
	// Beside it is fine
	parent := t.TempDir()
	t.Setenv("ROMS_DIR", filepath.Join(parent, "roms"))
	t.Setenv("LIBRARY_DIR", filepath.Join(parent, "roms-library"))
	writeLibrary(t, filepath.Join(parent, "roms-library"), map[string]string{"NES/Quest (USA).nes": "NES\x1aquest"})
	api := newAPI(t)
	api.register(t, "owner")
	if report, err := api.server.ScanLibrary(context.Background()); err != nil || report.AddedCount != 1 {
		t.Fatalf("beside: %+v, %v", report, err)
	}
}
