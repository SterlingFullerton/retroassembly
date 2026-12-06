package web

import (
	"net/http"
	"net/url"

	"retroassembly/server/internal/library"
)

// GET /api/v1/roms/search: a page of the games matching a search, best match first
func (s *Server) searchRoms(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	query := r.URL.Query()
	var check validation
	page := check.pageNumber("page", query, 1, maxPage)
	pageSize := check.pageNumber("page_size", query, maxPageSize, maxPageSize)
	var platform *string
	if value, present := field(query, "platform"); present {
		text, _ := check.OptionalString("platform", value, present, 0, 0)
		platform = &text
	}
	text := searchQuery(&check, query)
	if check.Failed(w) {
		return
	}
	platforms, err := s.platforms(r, scope)
	if err != nil {
		writeError(w, err)
		return
	}
	result, err := library.SearchRoms(r.Context(), scope, platforms, platform, text, page, pageSize)
	if err != nil {
		writeError(w, err)
		return
	}
	if err := s.withCovers(result.Roms); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// GET /api/v1/roms/search_counts: how many games match a search, in all and on each console, for the sidebar
func (s *Server) searchCounts(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	var check validation
	text := searchQuery(&check, r.URL.Query())
	if check.Failed(w) {
		return
	}
	platforms, err := s.platforms(r, scope)
	if err != nil {
		writeError(w, err)
		return
	}
	counts, err := library.CountSearchMatches(r.Context(), scope, platforms, text)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, counts)
}

// searchQuery is the required search, cleaned as every search is (library.CleanSearch); one longer than
// library.MaxSearchLength is cut, as the browser cuts it, rather than refused
func searchQuery(check *validation, values url.Values) string {
	value, present := field(values, "query")
	if text, ok := value.(string); ok {
		value = library.CleanSearch(text)
	}
	return check.String("query", value, present, 1)
}
