package web

import (
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
)

type gameList struct {
	Pagination struct {
		Total int `json:"total"`
	} `json:"pagination"`
	Redirect *struct {
		FileName string `json:"fileName"`
		Platform string `json:"platform"`
	} `json:"redirect"`
	Roms  []game `json:"roms"`
	Title string `json:"title"`
}

func gameIDs(games []game) []string {
	list := make([]string, len(games))
	for i, each := range games {
		list[i] = each.ID
	}
	return list
}

func TestPlayHistory(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	first, second := player.addGame("First.nes"), player.addGame("Second.nes")
	play := func(user *apiUser, romID string) response {
		// Plays are ordered by the millisecond they were recorded in, so each is given one of its own
		time.Sleep(2 * time.Millisecond)
		return user.form(http.MethodPost, "/api/v1/launch_records", url.Values{"core": {"fceumm"}, "rom": {romID}})
	}

	player.expect(http.StatusOK, play(player, first.ID))
	player.expect(http.StatusOK, play(player, second.ID))
	player.expect(http.StatusOK, play(player, first.ID))
	// Someone else's plays are their own history
	other.expect(http.StatusOK, play(other, first.ID))

	var history gameList
	player.expectJSON(http.StatusOK, &history, player.get("/api/v1/launch_records"))
	if got := gameIDs(history.Roms); len(got) != 2 || got[0] != first.ID || got[1] != second.ID || history.Pagination.Total != 2 {
		t.Fatalf("history: %+v", history)
	}
	player.expect(http.StatusBadRequest, player.get("/api/v1/launch_records?page=first"))
	player.expectJSON(http.StatusOK, &history, player.get("/api/v1/pages/library/history"))
	if len(history.Roms) != 2 || history.Title == "" {
		t.Fatalf("history page: %+v", history)
	}
	player.expectJSON(http.StatusOK, &history, player.get("/api/v1/pages/library/history?q=second"))
	if got := gameIDs(history.Roms); len(got) != 1 || got[0] != second.ID {
		t.Fatalf("history searched: %+v", history)
	}

	// Another player's history is their own, and they can't clear the player's
	other.expectJSON(http.StatusOK, &history, other.get("/api/v1/launch_records"))
	if got := gameIDs(history.Roms); len(got) != 1 || got[0] != first.ID {
		t.Fatalf("the other player's history: %+v", history)
	}
	other.expect(http.StatusOK, other.send(http.MethodDelete, "/api/v1/roms/"+first.ID+"/launch_records", "", nil))
	player.expectJSON(http.StatusOK, &history, player.get("/api/v1/launch_records"))
	if len(history.Roms) != 2 {
		t.Fatalf("history after another player cleared it: %+v", history)
	}

	player.expect(http.StatusOK, player.send(http.MethodDelete, "/api/v1/roms/"+first.ID+"/launch_records", "", nil))
	player.expectJSON(http.StatusOK, &history, player.get("/api/v1/launch_records"))
	if got := gameIDs(history.Roms); len(got) != 1 || got[0] != second.ID {
		t.Fatalf("history after clearing a game's: %+v", history)
	}
}

func TestLibraryPages(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	quest, puzzle := player.addGame("Quest (USA).nes"), player.addGame("Puzzle (USA).nes")

	var consoles struct {
		Consoles []struct {
			Count    int    `json:"count"`
			Platform string `json:"platform"`
		} `json:"consoles"`
	}
	player.expectJSON(http.StatusOK, &consoles, player.get("/api/v1/pages/library/consoles"))
	if len(consoles.Consoles) != 1 || consoles.Consoles[0].Platform != "nes" || consoles.Consoles[0].Count != 2 {
		t.Fatalf("consoles: %+v", consoles)
	}
	// Everyone sees the one library
	other.expectJSON(http.StatusOK, &consoles, other.get("/api/v1/pages/library/consoles"))
	if len(consoles.Consoles) != 1 || consoles.Consoles[0].Count != 2 {
		t.Fatalf("the other player's consoles: %+v", consoles)
	}

	var list gameList
	player.expectJSON(http.StatusOK, &list, player.get("/api/v1/pages/library/platform?platform=nes&sort=name"))
	if got := gameIDs(list.Roms); len(got) != 2 || got[0] != puzzle.ID || got[1] != quest.ID || list.Title == "" {
		t.Fatalf("NES: %+v", list)
	}
	player.expect(http.StatusNotFound, player.get("/api/v1/pages/library/platform?platform=nothing"))
	player.expect(http.StatusBadRequest, player.get("/api/v1/pages/library/platform"))
	// Super Famicom's page, with none of its games left, leads to SNES's
	player.expectJSON(http.StatusOK, &list, player.get("/api/v1/pages/library/platform?platform=sfc"))
	if list.Redirect == nil || list.Redirect.Platform != "snes" {
		t.Fatalf("Super Famicom: %+v", list)
	}

	var page struct {
		Rom    game        `json:"rom"`
		States []saveState `json:"states"`
		Title  string      `json:"title"`
	}
	player.expectJSON(http.StatusOK, &page, player.get("/api/v1/pages/library/rom?platform=nes&file_name="+url.QueryEscape(quest.FileName)))
	if page.Rom.ID != quest.ID || page.Title == "" || page.States == nil {
		t.Fatalf("game page: %+v", page)
	}
	player.expect(http.StatusNotFound, player.get("/api/v1/pages/library/rom?platform=nes&file_name=Missing.nes"))
	// The same game's page for anyone else, with no saves of the player's
	other.expectJSON(http.StatusOK, &page, other.get("/api/v1/pages/library/rom?platform=nes&file_name="+url.QueryEscape(quest.FileName)))
	if page.Rom.ID != quest.ID {
		t.Fatalf("the other player's game page: %+v", page)
	}
}

func TestSearchAndPicks(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	quest := player.addGame("Quest (USA).nes")
	player.addGame("Puzzle (USA).nes")

	var found gameList
	player.expectJSON(http.StatusOK, &found, player.get("/api/v1/roms/search?query=quest"))
	if got := gameIDs(found.Roms); len(got) != 1 || got[0] != quest.ID {
		t.Fatalf("search: %+v", found)
	}
	player.expectJSON(http.StatusOK, &found, player.get("/api/v1/roms/search?query=quest&platform=snes"))
	if len(found.Roms) != 0 {
		t.Fatalf("search on SNES: %+v", found)
	}
	player.expect(http.StatusBadRequest, player.get("/api/v1/roms/search"))
	// Only spaces is no search; a search longer than the browser sends is cut as the browser cuts it, on every path
	player.expect(http.StatusBadRequest, player.get("/api/v1/roms/search?query=%20%20"))
	player.expect(http.StatusBadRequest, player.get("/api/v1/roms/search_counts?query=%20%20"))
	long := url.QueryEscape("quest" + strings.Repeat(" ", 200) + strings.Repeat("x", 300))
	player.expectJSON(http.StatusOK, &found, player.get("/api/v1/roms/search?query="+long))
	if len(found.Roms) != 0 {
		t.Fatalf("long search: %+v", found)
	}
	player.expect(http.StatusOK, player.get("/api/v1/roms/search_counts?query="+long))
	other.expectJSON(http.StatusOK, &found, other.get("/api/v1/roms/search?query=quest"))
	if len(found.Roms) != 1 {
		t.Fatalf("the other player's search: %+v", found)
	}

	// On this day: the games released on a day of the year
	player.expect(http.StatusOK, player.form(http.MethodPatch, "/api/v1/roms/"+quest.ID, url.Values{"gameReleaseDate": {"06/30/1987"}}))
	var picks []game
	player.expectJSON(http.StatusOK, &picks, player.get("/api/v1/roms/on_this_day?date=06-30"))
	if got := gameIDs(picks); len(got) != 1 || got[0] != quest.ID {
		t.Fatalf("on this day: %+v", picks)
	}
	player.expectJSON(http.StatusOK, &picks, player.get("/api/v1/roms/on_this_day?date=07-01"))
	if len(picks) != 0 {
		t.Fatalf("on another day: %+v", picks)
	}
	player.expect(http.StatusBadRequest, player.get("/api/v1/roms/on_this_day?date=June%2030"))
	other.expectJSON(http.StatusOK, &picks, other.get("/api/v1/roms/on_this_day?date=06-30"))
	if len(picks) != 1 {
		t.Fatalf("the other player's: %+v", picks)
	}

	// Without ratings from the game info database, no game is picked for these
	for _, path := range []string{"/api/v1/roms/rediscover", "/api/v1/roms/play_together"} {
		player.expectJSON(http.StatusOK, &picks, player.get(path))
		if len(picks) != 0 {
			t.Fatalf("%s: %+v", path, picks)
		}
	}
}

// Every route that needs an account refuses a request without one
func TestSignedOutIsRefused(t *testing.T) {
	api := newAPI(t)
	api.register(t, "player")
	stranger := api.browser(t)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, "/api/v1/preference"}, {http.MethodPost, "/api/v1/preference"},
		{http.MethodPost, "/api/v1/preference/bioses"}, {http.MethodDelete, "/api/v1/preference/bioses"},
		{http.MethodGet, "/api/v1/states"}, {http.MethodPost, "/api/v1/states"}, {http.MethodDelete, "/api/v1/states/x"},
		{http.MethodGet, "/api/v1/game_saves"}, {http.MethodPost, "/api/v1/game_saves"},
		{http.MethodPost, "/api/v1/game_saves/x/restore"}, {http.MethodPost, "/api/v1/roms"},
		{http.MethodPatch, "/api/v1/roms/x"}, {http.MethodDelete, "/api/v1/roms/x"}, {http.MethodDelete, "/api/v1/roms"},
		{http.MethodPost, "/api/v1/roms/x/boxart"}, {http.MethodPost, "/api/v1/roms/x/thumbnail"},
		{http.MethodGet, "/api/v1/roms/x/content"}, {http.MethodGet, "/api/v1/roms/by_files"},
		{http.MethodGet, "/api/v1/launch_records"}, {http.MethodPost, "/api/v1/launch_records"},
		{http.MethodGet, "/api/v1/roms/search"}, {http.MethodGet, "/api/v1/roms/on_this_day"},
		{http.MethodGet, "/api/v1/pages/library/home"}, {http.MethodGet, "/api/v1/pages/library/consoles"},
		{http.MethodGet, "/api/v1/files/roms/nes/x.nes"},
	} {
		if answer := stranger.send(route.method, route.path, "", nil); answer.status != http.StatusUnauthorized {
			t.Errorf("%s %s answered %d", route.method, route.path, answer.status)
		}
	}
}

// Play history is each account's own, and stays whatever role the account is given
func TestPlayHistoryOutlastsARoleChange(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	added := admin.addGame("Quest (USA).nes")
	admin.expect(http.StatusOK, admin.form(http.MethodPost, "/api/v1/users",
		url.Values{"password": {"password-guest"}, "role": {"player"}, "username": {"guest"}}))
	guest := api.login(t, "guest")
	guest.expect(http.StatusOK, guest.form(http.MethodPost, "/api/v1/launch_records", url.Values{"core": {"fceumm"}, "rom": {added.ID}}))
	var history gameList
	for _, role := range []string{"contributor", "admin", "player"} {
		admin.expect(http.StatusOK, admin.form(http.MethodPatch, "/api/v1/users/"+guest.id, url.Values{"role": {role}}))
		for _, path := range []string{"/api/v1/launch_records", "/api/v1/pages/library/history"} {
			guest.expectJSON(http.StatusOK, &history, guest.get(path))
			if len(history.Roms) != 1 || history.Pagination.Total != 1 {
				t.Fatalf("%s as %s: %+v", path, role, history)
			}
		}
	}
	admin.expectJSON(http.StatusOK, &history, admin.get("/api/v1/launch_records"))
	if len(history.Roms) != 0 {
		t.Fatalf("the admin has the guest's history: %+v", history)
	}
}

// A search's matches are kept between its requests, but never past a change to the library
func TestSearchSeesChangesAtOnce(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	count := func() int {
		var counts struct {
			Games     int `json:"games"`
			Favorites int `json:"favorites"`
		}
		player.expectJSON(http.StatusOK, &counts, player.get("/api/v1/roms/search_counts?query=quest"))
		return counts.Games*10 + counts.Favorites
	}
	first := player.addGame("Quest (USA).nes")
	if got := count(); got != 10 {
		t.Fatalf("one game: %d", got)
	}
	if got := count(); got != 10 {
		t.Fatalf("asked again: %d", got)
	}
	second := player.addGame("Quest II (USA).nes")
	if got := count(); got != 20 {
		t.Fatalf("after adding one: %d", got)
	}
	player.expect(http.StatusOK, player.json(http.MethodPost, "/api/v1/favorites", map[string]string{"romId": second.ID}))
	if got := count(); got != 21 {
		t.Fatalf("after a favorite: %d", got)
	}
	player.expect(http.StatusOK, player.send(http.MethodDelete, "/api/v1/roms/"+first.ID, "", nil))
	if got := count(); got != 11 {
		t.Fatalf("after deleting one: %d", got)
	}
}

// A page or page size no list can have is refused, rather than failing the answer; a page in a page's address that
// can't be one is the first
func TestPagesAreWholeNumbers(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	player.addGame("Quest (USA).nes")
	for _, query := range []string{"page_size=0", "page_size=101", "page_size=1.5", "page=Infinity", "page=0", "page=-1",
		"page_size=Infinity"} {
		player.expect(http.StatusBadRequest, player.get("/api/v1/roms/search?query=quest&"+query))
		player.expect(http.StatusBadRequest, player.get("/api/v1/launch_records?"+query))
	}
	player.expect(http.StatusOK, player.get("/api/v1/roms/search?query=quest&page=2&page_size=1"))
	for _, page := range []string{"Infinity", "-Infinity", "1e300", "2.5"} {
		player.expect(http.StatusOK, player.get("/api/v1/pages/library/roms?page="+page))
	}
}

// A list for at least so many players has the games known to have that many, and, for playing together, only those on
// a console with that many controllers: the NES has two, the N64 four. Searching keeps to them too
func TestListsByPlayers(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	four, two, one, unknown, n64 := admin.addGame("Game Four.nes"), admin.addGame("Game Two.nes"),
		admin.addGame("Game One.nes"), admin.addGame("Game Unknown.nes"), admin.addGame("Game Party.nes")
	for id, players := range map[string]int{four.ID: 4, two.ID: 2, one.ID: 1, n64.ID: 4} {
		if _, err := api.database.Exec(`UPDATE roms SET game_players = ? WHERE id = ?`, players, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := api.database.Exec(`UPDATE roms SET platform = 'n64' WHERE id = ?`, n64.ID); err != nil {
		t.Fatal(err)
	}
	listed := func(address string) []string {
		t.Helper()
		var list gameList
		admin.expectJSON(http.StatusOK, &list, admin.get(address))
		if list.Pagination.Total != len(list.Roms) {
			t.Fatalf("%s: total %d for %d games", address, list.Pagination.Total, len(list.Roms))
		}
		ids := gameIDs(list.Roms)
		slices.Sort(ids)
		return ids
	}
	sorted := func(ids ...string) []string {
		slices.Sort(ids)
		return ids
	}
	for address, want := range map[string][]string{
		"/api/v1/pages/library/roms":                             sorted(four.ID, two.ID, one.ID, unknown.ID, n64.ID),
		"/api/v1/pages/library/roms?players=2":                   sorted(four.ID, two.ID, n64.ID),
		"/api/v1/pages/library/roms?players=4":                   sorted(four.ID, n64.ID),
		"/api/v1/pages/library/roms?players=4&together=1":        sorted(n64.ID),
		"/api/v1/pages/library/roms?players=2&together=1":        sorted(four.ID, two.ID, n64.ID),
		"/api/v1/pages/library/roms?players=4&q=game":            sorted(four.ID, n64.ID),
		"/api/v1/pages/library/roms?players=4&together=1&q=game": sorted(n64.ID),
		"/api/v1/pages/library/platform?platform=nes&players=3":  sorted(four.ID),
		// Anything else is no filter
		"/api/v1/pages/library/roms?players=9": sorted(four.ID, two.ID, one.ID, unknown.ID, n64.ID),
	} {
		if got := listed(address); !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", address, got, want)
		}
	}
}

func TestListsByGenreAndPublisher(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	racer, both, puzzle, bare, n64 := admin.addGame("Game Racer.nes"), admin.addGame("Game Both.nes"),
		admin.addGame("Game Puzzle.nes"), admin.addGame("Game Bare.nes"), admin.addGame("Game Party.nes")
	for id, values := range map[string][2]string{
		racer.ID: {"Racing", "Nintendo"}, both.ID: {"Action, Racing", "Capcom"}, puzzle.ID: {"Puzzle", "Nintendo"},
		n64.ID: {"Action,Platform", ""},
	} {
		if _, err := api.database.Exec(`UPDATE roms SET game_genres = ?, game_publisher = ? WHERE id = ?`, values[0], values[1], id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := api.database.Exec(`UPDATE roms SET platform = 'n64' WHERE id = ?`, n64.ID); err != nil {
		t.Fatal(err)
	}
	listed := func(address string) []string {
		t.Helper()
		var list gameList
		admin.expectJSON(http.StatusOK, &list, admin.get(address))
		if list.Pagination.Total != len(list.Roms) {
			t.Fatalf("%s: total %d for %d games", address, list.Pagination.Total, len(list.Roms))
		}
		ids := gameIDs(list.Roms)
		slices.Sort(ids)
		return ids
	}
	sorted := func(ids ...string) []string {
		slices.Sort(ids)
		return ids
	}
	for address, want := range map[string][]string{
		"/api/v1/pages/library/roms?genre=Racing": sorted(racer.ID, both.ID),
		// One of several genres, whether or not a space follows the comma between them
		"/api/v1/pages/library/roms?genre=Action":   sorted(both.ID, n64.ID),
		"/api/v1/pages/library/roms?genre=Platform": sorted(n64.ID),
		// Part of a genre's name isn't the genre
		"/api/v1/pages/library/roms?genre=Rac": sorted(),
		// Either of two genres
		"/api/v1/pages/library/roms?genre=Puzzle&genre=Platform": sorted(puzzle.ID, n64.ID),
		// The games without one
		"/api/v1/pages/library/roms?genre=-":                      sorted(bare.ID),
		"/api/v1/pages/library/roms?genre=-&genre=Puzzle":         sorted(bare.ID, puzzle.ID),
		"/api/v1/pages/library/roms?publisher=Nintendo":           sorted(racer.ID, puzzle.ID),
		"/api/v1/pages/library/roms?publisher=-":                  sorted(bare.ID, n64.ID),
		"/api/v1/pages/library/roms?publisher=-&publisher=Capcom": sorted(bare.ID, n64.ID, both.ID),
		// A genre and a publisher: both
		"/api/v1/pages/library/roms?genre=Racing&publisher=Nintendo": sorted(racer.ID),
		// With a search, and on a console's page
		"/api/v1/pages/library/roms?genre=Racing&q=game":           sorted(racer.ID, both.ID),
		"/api/v1/pages/library/platform?platform=nes&genre=Action": sorted(both.ID),
	} {
		if got := listed(address); !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", address, got, want)
		}
	}

	// What a list's games have, each with how many: the most common first, the games without one last
	var facets struct {
		Genres, Publishers []struct {
			Count int
			Value string
		}
	}
	said := func(address string) string {
		t.Helper()
		admin.expectJSON(http.StatusOK, &facets, admin.get(address))
		return fmt.Sprint(facets.Genres, facets.Publishers)
	}
	if got, want := said("/api/v1/roms/facets"), "[{2 Action} {2 Racing} {1 Platform} {1 Puzzle} {1 -}] [{2 Nintendo} {1 Capcom} {2 -}]"; got != want {
		t.Errorf("every game's: %s, want %s", got, want)
	}
	if got, want := said("/api/v1/roms/facets?platform=n64"), "[{1 Action} {1 Platform}] [{1 -}]"; got != want {
		t.Errorf("a console's: %s, want %s", got, want)
	}
	admin.expect(http.StatusOK, admin.json(http.MethodPost, "/api/v1/favorites", map[string]string{"romId": puzzle.ID}))
	if got, want := said("/api/v1/roms/facets?favorite=1"), "[{1 Puzzle}] [{1 Nintendo}]"; got != want {
		t.Errorf("the favorites': %s, want %s", got, want)
	}
	api.browser(t).expect(http.StatusUnauthorized, api.browser(t).get("/api/v1/roms/facets"))
}
