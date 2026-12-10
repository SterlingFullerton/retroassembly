package web

import (
	"log"
	"mime"
	"net/http"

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
