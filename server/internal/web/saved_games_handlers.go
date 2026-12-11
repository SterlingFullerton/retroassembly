package web

import (
	"net/http"

	"retroassembly/server/internal/library"
)

// GET /api/v1/saves: the player's own saves by game, with what they take on disk and what they may take
func (s *Server) listSaves(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	overview, err := library.ListSavedGames(r.Context(), scope, s.config.SavesQuota)
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, overview)
}

// DELETE /api/v1/saves/{rom}: deletes all the player's own saves of a game, in the library or removed from it
func (s *Server) deleteSaves(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	gameSaves, snapshots, err := library.DeleteSavesOfGame(r.Context(), scope, r.PathValue("rom"))
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"gameSaves": gameSaves, "snapshots": snapshots})
}
