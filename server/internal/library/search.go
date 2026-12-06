package library

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"retroassembly/server/internal/db"
	"retroassembly/server/internal/search"
)

// SearchScope narrows a search: to a console (all the consoles shown for none), and to favorites
type SearchScope struct {
	Favorite  bool
	Platform  string
	Platforms []string
}

func nullString(value sql.NullString) string {
	if value.Valid {
		return value.String
	}
	return ""
}

func number(value any) float64 {
	switch v := value.(type) {
	case int64:
		return float64(v)
	case float64:
		return v
	}
	return 0
}

// A search's matches are kept for a short while, as one search asks for them several times: for its list, for the
// counts beside it, and again for each further page. They are kept only while the games and favorites are as they were,
// so a game added, renamed, removed or made a favorite is in the next search. Requests for the same search at the same
// time, as a list's and its counts' are, wait for one to find them
type searchKey struct {
	database              *sql.DB
	user, owner, platform string
	platforms, query      string
	favorite              bool
}

type searchResult struct {
	matches  []*search.Candidate
	searched int
	// The library's version when they were found (see libraryVersion), and when that was
	version int64
	found   time.Time
}

// A search being run, which other requests for it wait for
// MaxSearchLength is the longest search, in UTF-16 code units as the browser counts them (maxSearchLength in
// src/utils/isomorphic/search.ts, checked by a test)
const MaxSearchLength = 100

// CleanSearch is a search as the browser sends it: spaces collapsed and trimmed, and cut to MaxSearchLength. Every
// search the server runs goes through it, so a longer one costs no more and is kept once
func CleanSearch(text string) string {
	text = strings.Join(strings.Fields(text), " ")
	if units := utf16.Encode([]rune(text)); len(units) > MaxSearchLength {
		text = strings.TrimRight(string(utf16.Decode(units[:MaxSearchLength])), " \uFFFD")
	}
	return text
}

type searchRun struct {
	done    chan struct{}
	version int64
	result  searchResult
	err     error
}

const (
	searchesKept    = 32
	searchesKeptFor = time.Minute
)

var searches = struct {
	sync.Mutex
	results map[searchKey]searchResult
	running map[searchKey]*searchRun
}{results: map[searchKey]searchResult{}, running: map[searchKey]*searchRun{}}

// libraryVersion goes up with every change to the games or the favorites, made by anything: triggers on those tables
// count them (migration 0017). Saves, save states and play history don't change it
func libraryVersion(ctx context.Context, database *sql.DB) (version int64, err error) {
	err = database.QueryRowContext(ctx, `SELECT version FROM library_version WHERE id = 1`).Scan(&version)
	return version, err
}

// FindSearchMatches is every game in the list that matches a search, best match first, and how many games were
// searched. The quick search and a game list's search box both use it, so they find the same games in the same order.
// The matches are shared between the requests of one search, and must not be changed
func FindSearchMatches(ctx context.Context, scope Scope, narrow SearchScope, query string) ([]*search.Candidate, int, error) {
	query = CleanSearch(query)
	key := searchKey{
		database: scope.Database, favorite: narrow.Favorite, owner: scope.LibraryOwnerID, platform: narrow.Platform,
		platforms: strings.Join(narrow.Platforms, ","), query: query, user: scope.User.ID,
	}
	version, err := libraryVersion(ctx, scope.Database)
	if err != nil {
		return nil, 0, err
	}
	searches.Lock()
	kept, found := searches.results[key]
	if found && kept.version == version && time.Since(kept.found) < searchesKeptFor {
		searches.Unlock()
		return kept.matches, kept.searched, nil
	}
	if running := searches.running[key]; running != nil && running.version == version {
		searches.Unlock()
		select {
		case <-running.done:
		case <-ctx.Done():
			return nil, 0, ctx.Err()
		}
		// Unless it failed, as when the request that ran it went away; this one then runs it itself
		if running.err == nil {
			return running.result.matches, running.result.searched, nil
		}
		return findAndKeep(ctx, scope, narrow, query, key, version, nil)
	}
	run := &searchRun{done: make(chan struct{}), version: version}
	searches.running[key] = run
	searches.Unlock()
	return findAndKeep(ctx, scope, narrow, query, key, version, run)
}

// findAndKeep finds a search's matches and keeps them; with run, it tells those waiting for it too
func findAndKeep(ctx context.Context, scope Scope, narrow SearchScope, query string, key searchKey, version int64,
	run *searchRun) (matches []*search.Candidate, searched int, err error) {
	if run != nil {
		defer func() {
			if recovered := recover(); recovered != nil {
				err = fmt.Errorf("search: %v", recovered)
			}
			run.result, run.err = searchResult{matches: matches, searched: searched}, err
			searches.Lock()
			if searches.running[key] == run {
				delete(searches.running, key)
			}
			searches.Unlock()
			close(run.done)
		}()
	}
	matches, searched, err = findSearchMatches(ctx, scope, narrow, query)
	if err != nil {
		return nil, 0, err
	}
	searches.Lock()
	defer searches.Unlock()
	if len(searches.results) >= searchesKept {
		// Few are kept, so making room is letting go of the stale ones, or else of them all
		for old, result := range searches.results {
			if result.version != version || time.Since(result.found) >= searchesKeptFor {
				delete(searches.results, old)
			}
		}
		if len(searches.results) >= searchesKept {
			clear(searches.results)
		}
	}
	searches.results[key] = searchResult{found: time.Now(), matches: matches, searched: searched, version: version}
	return matches, searched, nil
}

func findSearchMatches(ctx context.Context, scope Scope, narrow SearchScope, query string) ([]*search.Candidate, int, error) {
	where := `roms.user_id = ? AND roms.status = ? AND ` + listedOnce
	arguments := []any{scope.User.ID, scope.LibraryOwnerID, db.StatusNormal}
	if narrow.Platform != "" {
		where += ` AND roms.platform = ?`
		arguments = append(arguments, narrow.Platform)
	} else {
		where += ` AND roms.platform IN (` + placeholders(len(narrow.Platforms)) + `)`
		arguments = append(arguments, strings2any(narrow.Platforms)...)
	}
	if narrow.Favorite {
		where += ` AND favorites.id IS NOT NULL`
	}
	// Only what matching needs is read for every game. How many people rated each, read from its LaunchBox data, is read
	// for the matches alone, to sort them
	rows, err := scope.Database.QueryContext(ctx, `
		SELECT roms.file_name, roms.game_developer, roms.game_name, roms.game_publisher, roms.game_title, roms.id,
			favorites.id IS NOT NULL, roms.platform
		FROM roms `+favoriteJoin()+` WHERE `+where, arguments...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var candidates []*search.Candidate
	for rows.Next() {
		var (
			candidate                                 search.Candidate
			developer, gameName, publisher, gameTitle sql.NullString
		)
		if err := rows.Scan(&candidate.FileName, &developer, &gameName, &publisher, &gameTitle, &candidate.ID,
			&candidate.IsFavorite, &candidate.Platform); err != nil {
			return nil, 0, err
		}
		candidate.GameDeveloper, candidate.GameName = nullString(developer), nullString(gameName)
		candidate.GamePublisher, candidate.GameTitle = nullString(publisher), nullString(gameTitle)
		candidate.Title = search.ShownTitle(candidate.GameTitle, candidate.Platform, candidate.GameName, candidate.FileName)
		candidates = append(candidates, &candidate)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	rows.Close()
	matches := search.Match(candidates, search.NormalizeQuery(query))
	if err := readPopularity(ctx, scope, matches); err != nil {
		return nil, 0, err
	}
	search.Sort(matches)
	return matches, len(candidates), nil
}

// readPopularity reads how many people rated each match on LaunchBox
func readPopularity(ctx context.Context, scope Scope, matches []*search.Candidate) error {
	if len(matches) == 0 {
		return nil
	}
	byID := make(map[string]*search.Candidate, len(matches))
	ids := make([]string, len(matches))
	for i, match := range matches {
		byID[match.ID], ids[i] = match, match.ID
	}
	rows, err := scope.Database.QueryContext(ctx, `SELECT roms.id, `+ratingCount+` FROM roms
		WHERE roms.id IN (SELECT value FROM json_each(?))`, string(mustJSON(ids)))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id         string
			popularity any
		)
		if err := rows.Scan(&id, &popularity); err != nil {
			return err
		}
		if match := byID[id]; match != nil {
			match.Popularity = number(popularity)
		}
	}
	return rows.Err()
}

// SearchPage is a page of the games matching a search, as the quick search shows them
type SearchPage struct {
	Pagination Pagination
	// Left out of the answer when the search wasn't narrowed to a console
	Platform     *string
	Query        string
	Roms         []Object
	TrimmedQuery string
}

func (p SearchPage) MarshalJSON() ([]byte, error) {
	object := Object{{"pagination", p.Pagination}}
	if p.Platform != nil {
		object = append(object, Field{"platform", *p.Platform})
	}
	object = append(object, Field{"query", p.Query}, Field{"roms", p.Roms}, Field{"trimmedQuery", p.TrimmedQuery})
	return object.MarshalJSON()
}

// SearchRoms is a page of the games matching a search, best match first
func SearchRoms(ctx context.Context, scope Scope, platforms []string, platform *string, query string, page, pageSize float64) (*SearchPage, error) {
	narrow := SearchScope{Platforms: platforms}
	if platform != nil {
		narrow.Platform = *platform
	}
	ranked, _, err := FindSearchMatches(ctx, scope, narrow, query)
	if err != nil {
		return nil, err
	}
	// Whole rows only for the page returned
	offset := int(math.Max(0, (page-1)*pageSize))
	end := min(len(ranked), offset+int(math.Max(0, pageSize)))
	var pageIDs []string
	for i := offset; i < end; i++ {
		pageIDs = append(pageIDs, ranked[i].ID)
	}
	roms, err := romRows(ctx, scope, pageIDs, true)
	if err != nil {
		return nil, err
	}
	return &SearchPage{
		Pagination: Pagination{
			Current: page, Pages: math.Ceil(float64(len(ranked)) / pageSize), Size: pageSize, Total: int64(len(ranked)),
		},
		Platform:     platform,
		Query:        query,
		Roms:         roms,
		TrimmedQuery: search.NormalizeQuery(query),
	}, nil
}

// SearchCounts is how many games match a search, in all and on each console, and how many of them are favorites or
// have been played, for the counts beside each link in the sidebar
type SearchCounts struct {
	Favorites int    `json:"favorites"`
	Games     int    `json:"games"`
	History   int64  `json:"history"`
	Platforms Object `json:"platforms"`
}

// CountSearchMatches counts the same matches the lists show, from the same search
func CountSearchMatches(ctx context.Context, scope Scope, platforms []string, query string) (*SearchCounts, error) {
	matches, _, err := FindSearchMatches(ctx, scope, SearchScope{Platforms: platforms}, query)
	if err != nil {
		return nil, err
	}
	counts := &SearchCounts{Games: len(matches), Platforms: Object{}}
	for _, match := range matches {
		current, _ := counts.Platforms.Get(match.Platform).(int)
		counts.Platforms.Set(match.Platform, current+1)
		if match.IsFavorite {
			counts.Favorites++
		}
	}
	if len(matches) > 0 {
		ids := make([]string, len(matches))
		for i, match := range matches {
			ids[i] = match.ID
		}
		// One list, not a parameter for each match: a broad search matches more games than a query takes parameters
		err := scope.Database.QueryRowContext(ctx,
			`SELECT count(DISTINCT rom_id) FROM launch_records WHERE user_id = ? AND status = ?
				AND rom_id IN (SELECT value FROM json_each(?))`,
			scope.User.ID, db.StatusNormal, string(mustJSON(ids))).Scan(&counts.History)
		if err != nil {
			return nil, err
		}
	}
	return counts, nil
}
