package library

import (
	"os"
	"path/filepath"
	"testing"

	"retroassembly/server/internal/files"
)

// A deleted game's saves are kept on disk but no player can see or delete them, so they aren't counted
func TestSavesSizeLeavesOutDeletedGames(t *testing.T) {
	root := t.TempDir()
	write := func(name string, size int) {
		t.Helper()
		full := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("states/sam/nes/kept/a.state", 100)
	write("states/sam/nes/kept/a.png", 10)
	write("states/sam/nes/gone/b.state", 1000)
	write("game-saves/sam/nds/gone/c.sav", 2000)
	write("game-saves/sam/nds/kept/d.sav", 20)
	// A game whose console folder happens to be named as a deleted game is still counted
	write("states/sam/gone/other/e.state", 5)
	write("states/ada/nes/kept/f.state", 7000)

	storage := files.Storage{Path: func(id string) (string, bool) { return filepath.Join(root, filepath.FromSlash(id)), true }}
	if got := savesSize(storage, "sam", map[string]bool{"gone": true}); got != 135 {
		t.Errorf("without the deleted game: %d, want 135", got)
	}
	if got := savesSize(storage, "sam", nil); got != 3135 {
		t.Errorf("with everything: %d, want 3135", got)
	}
}
