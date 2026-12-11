package web

import (
	"archive/zip"
	"log"
	"mime"
	"net/http"
	"regexp"
	"strconv"

	"retroassembly/server/internal/ids"
	"retroassembly/server/internal/library"
)

// GET /api/v1/roms/{id}/saves_backup: the player's saves of a game as one zip (see library.SaveBackup), with its
// snapshots unless states=0
func (s *Server) downloadSaveBackup(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	withStates := r.URL.Query().Get("states") != "0"
	backup, err := library.FindSaveBackup(r.Context(), scope, r.PathValue("id"), withStates)
	if err != nil {
		writeError(w, err)
		return
	}
	header := w.Header()
	header.Set("Content-Type", "application/zip")
	header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": backup.Name}))
	header.Set("Cache-Control", "no-store")
	// The answer has begun by the time a file can fail to be read: the zip is then cut short, which no reader takes
	// for a whole one
	if err := backup.Write(w); err != nil {
		log.Printf("save backup of %s: %v", r.PathValue("id"), err)
	}
}

// POST /api/v1/roms/{id}/saves_backup: puts a backup's saves back on a game, as the player's own (see
// library.RestoreSaveBackup). With confirm, one made from a game with another file name is put back too
func (s *Server) restoreSaveBackup(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if !parseFormHolding(w, r, fileBodyLimit, saveFormMemory) {
		return
	}
	values := r.PostForm
	var check validation
	upload := formFile(r, "file")
	check.File("file", upload, values, "File")
	if check.Failed(w) {
		return
	}
	content, err := upload.Open()
	if err != nil {
		writeError(w, err)
		return
	}
	defer content.Close()
	archive, err := zip.NewReader(content, upload.Size)
	if err != nil {
		writeError(w, library.ErrNotSaveBackup)
		return
	}
	result, err := library.RestoreSaveBackup(r.Context(), scope, library.SaveBackupRestore{
		Archive: archive, Confirmed: values.Get("confirm") == "true", KnownCore: func(core string) bool { return s.cores[core] },
		Quota: s.config.SavesQuota, Rom: r.PathValue("id"),
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// A backup of all a player's saves may be far larger than one file put on the server otherwise
const libraryBackupBodyLimit = 4 << 30

// GET /api/v1/saves_backup: all the player's saves as one zip (see library.LibrarySaveBackup), with their snapshots
// unless states=0. A backup larger than a file may be (SAVES_BACKUP_PART_GB) is in several, each asked for by its
// number as part. With check=1, only how many games it would hold and the files it's in
// backupID is what the files of one backup may share: an id as the server makes them
var backupID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,40}$`)

func (s *Server) downloadLibrarySaveBackup(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	backup, err := library.FindLibrarySaveBackup(r.Context(), scope, r.URL.Query().Get("states") != "0", s.config.SavesBackupPart)
	if err != nil {
		writeError(w, err)
		return
	}
	// Asked before the download is begun, which can't say there's nothing to back up, or that it's in several files
	if r.URL.Query().Get("check") == "1" {
		// The id is for the files to share, when there are several: each is asked for with it
		writeJSON(w, http.StatusOK, map[string]any{"backup": ids.New(), "games": backup.Games(), "parts": backup.Parts()})
		return
	}
	// One of its files, counted from 1: the only one when none is asked for
	number := 1
	if part := r.URL.Query().Get("part"); part != "" {
		if number, err = strconv.Atoi(part); err != nil {
			number = 0
		}
	}
	id := r.URL.Query().Get("backup")
	if !backupID.MatchString(id) {
		id = ""
	}
	if backup, err = backup.Part(number, id); err != nil {
		writeError(w, err)
		return
	}
	header := w.Header()
	header.Set("Content-Type", "application/zip")
	header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": backup.Name}))
	header.Set("Cache-Control", "no-store")
	// As with one game's: a file that can't be read cuts the zip short
	if err := backup.Write(w); err != nil {
		log.Printf("save backup of %s's library: %v", scope.User.ID, err)
	}
}

// POST /api/v1/saves_backup: puts a backup's saves back on the games of the player's library (see
// library.RestoreLibrarySaveBackup)
func (s *Server) restoreLibrarySaveBackup(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if !parseFormHolding(w, r, libraryBackupBodyLimit, saveFormMemory) {
		return
	}
	var check validation
	upload := formFile(r, "file")
	check.File("file", upload, r.PostForm, "File")
	if check.Failed(w) {
		return
	}
	content, err := upload.Open()
	if err != nil {
		writeError(w, err)
		return
	}
	defer content.Close()
	archive, err := zip.NewReader(content, upload.Size)
	if err != nil {
		writeError(w, library.ErrNotSaveBackup)
		return
	}
	result, err := library.RestoreLibrarySaveBackup(r.Context(), scope, library.SaveBackupRestore{
		Archive: archive, KnownCore: func(core string) bool { return s.cores[core] }, Quota: s.config.SavesQuota,
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
