package web

import (
	"net/http"

	"retroassembly/server/internal/cdn"
	"retroassembly/server/internal/library"
)

// GET /api/v1/saves: the player's own saves by game, with what they take on disk and what they may take
func (s *Server) listSaves(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	overview, err := library.ListSavedGames(r.Context(), scope, s.config.SavesQuota)
	if err != nil {
		writeError(w, err)
		return
	}
	// Which pictures the server has for each game, so the page doesn't ask for ones that don't exist
	if s.cdn != nil {
		for _, game := range overview.Games {
			candidates, err := s.cdn.CoverCandidates(cdn.Rom{
				FileName: game.FileName, Platform: game.Platform, Metadata: cdn.ParseMetadata(game.RawGameMetadata),
			})
			if err == nil {
				game.CoverCandidates = candidates
			}
		}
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

// DELETE /api/v1/older_snapshots: deletes the player's automatic snapshots past the newest few, of the game named by
// ?rom= or of every game. Snapshots made by hand are kept
func (s *Server) deleteOlderSnapshots(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	snapshots, size, err := library.DeleteOlderSnapshots(r.Context(), scope, r.URL.Query().Get("rom"))
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"size": size, "snapshots": int64(snapshots)})
}

// GET /api/v1/saves/{rom}/snapshots: the player's own snapshots of a game, in the library or removed from it
func (s *Server) listSavesSnapshots(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	snapshots, err := library.SnapshotsOfGame(r.Context(), scope, r.PathValue("rom"))
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, snapshots)
}
