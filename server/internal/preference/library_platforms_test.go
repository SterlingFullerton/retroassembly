package preference

import (
	"context"
	"database/sql"
	"path/filepath"
	"slices"
	"testing"

	_ "modernc.org/sqlite"

	"retroassembly/server/internal/db"
)

// A console's first game shows at once once the cache is forgotten, as a scan, upload or delete does, rather than a
// minute later
func TestForgetLibraryPlatforms(t *testing.T) {
	database, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "roms.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if _, err := database.Exec(`CREATE TABLE roms (platform TEXT, user_id TEXT, status INTEGER)`); err != nil {
		t.Fatal(err)
	}
	settings := &Settings{cache: map[string]libraryPlatforms{}, platforms: []string{"gba", "nes", "wii"}}
	ctx := context.Background()
	add := func(platform string) {
		t.Helper()
		if _, err := database.Exec(`INSERT INTO roms VALUES (?, 'owner', ?)`, platform, db.StatusNormal); err != nil {
			t.Fatal(err)
		}
	}
	add("nes")
	if got, _ := settings.libraryPlatforms(ctx, database, "owner"); !slices.Equal(got, []string{"nes"}) {
		t.Fatalf("got %v", got)
	}
	add("wii")
	if got, _ := settings.libraryPlatforms(ctx, database, "owner"); !slices.Equal(got, []string{"nes"}) {
		t.Fatalf("kept for a while: got %v", got)
	}
	settings.ForgetLibraryPlatforms("owner")
	if got, _ := settings.libraryPlatforms(ctx, database, "owner"); !slices.Equal(got, []string{"nes", "wii"}) {
		t.Fatalf("after forgetting: got %v", got)
	}
}
