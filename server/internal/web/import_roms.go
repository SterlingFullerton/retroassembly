package web

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"

	"retroassembly/server/internal/auth"
	"retroassembly/server/internal/files"
	"retroassembly/server/internal/library"
)

// Adding games that are on the server already, as an admin at the server's command line would rather than by uploading
// them through a browser: `retroassembly import-roms --platform psp FILE...`. Each file goes the way an upload does
// (addRom): it's looked up in the game info database, stored under its digest and added to the library, as its owner.
// It's moved into the games folder, which is a rename when it's on the same disk

// ImportedRom is what became of one file
type ImportedRom struct {
	Err  error
	File string
	ID   string
}

// ImportRoms adds `paths`, games for `platform`, to the library, telling `done` of each as it's finished. A file that
// can't be added is left where it is
func (s *Server) ImportRoms(ctx context.Context, platform string, paths []string, done func(ImportedRom)) error {
	if _, known := s.fileExtensions[platform]; !known {
		return fmt.Errorf("unknown platform %q", platform)
	}
	ownerID, err := auth.AdminID(ctx, s.database)
	if err != nil {
		return err
	}
	if ownerID == "" {
		return errors.New("the library has no owner yet: create the first account first")
	}
	scope := library.Scope{
		Database:       s.database,
		Language:       "en",
		LibraryOwnerID: ownerID,
		Messages:       s.languages.T,
		MaxAutoStates:  s.config.MaxAutoStatesPerRom,
		Storage:        files.Storage{Path: s.config.FilePath},
		User:           &auth.User{ID: ownerID, Role: auth.RoleAdmin},
	}
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return err
		}
		id, err := s.importRom(ctx, scope, platform, path)
		done(ImportedRom{Err: err, File: path, ID: id})
	}
	return nil
}

func (s *Server) importRom(ctx context.Context, scope library.Scope, platform, path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return "", err
	}
	if !info.Mode().IsRegular() {
		file.Close()
		return "", errors.New("not a file")
	}
	digest, err := files.Digest(file)
	file.Close()
	if err != nil {
		return "", err
	}
	name := filepath.Base(path)
	rom, err := s.addRom(ctx, scope, &upload{digest: digest, fileName: name, name: "file", path: path, size: info.Size()},
		"", false, platform)
	if err != nil {
		return "", err
	}
	// A file whose content was stored already (another game's, or the same game's added before) isn't moved: it's
	// let go, as an upload is, so it isn't added again the next time
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		log.Printf("import: %s was added but couldn't be removed: %v", path, err)
	}
	id, _ := rom.Get("id").(string)
	return id, nil
}
