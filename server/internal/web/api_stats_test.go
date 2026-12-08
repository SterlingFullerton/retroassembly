package web

import (
	"net/http"
	"net/url"
	"testing"
)

type statsAnswer struct {
	Consoles []struct {
		Name    string `json:"name"`
		Seconds int64  `json:"seconds"`
	} `json:"consoles"`
	GamesPlayed  int64 `json:"gamesPlayed"`
	GamesStarted int64 `json:"gamesStarted"`
	Genres       []struct {
		Launches int64  `json:"launches"`
		Name     string `json:"name"`
		Seconds  int64  `json:"seconds"`
	} `json:"genres"`
	MostPlayed []struct {
		Launches int64 `json:"launches"`
		Rom      struct {
			ID string `json:"id"`
		} `json:"rom"`
		Seconds int64 `json:"seconds"`
	} `json:"mostPlayed"`
	LastPlayedAt *string `json:"lastPlayedAt"`
	PlaySeconds  int64   `json:"playSeconds"`
}

func TestPlayTimeAndStats(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")
	other := api.register(t, "other")
	long := admin.addGame("long.nes")
	short := admin.addGame("short.nes")
	if _, err := api.database.Exec(`UPDATE roms SET game_genres = 'Action,Platform' WHERE id = ?`, long.ID); err != nil {
		t.Fatal(err)
	}

	// Started twice, and played a minute; the other started once and never reported
	for _, game := range []game{long, long, short} {
		player.expect(http.StatusOK, player.form(http.MethodPost, "/api/v1/launch_records", url.Values{"core": {"fceumm"}, "rom": {game.ID}}))
	}
	player.expect(http.StatusOK, player.form(http.MethodPost, "/api/v1/play_time", url.Values{"rom": {long.ID}, "seconds": {"60"}}))
	// Reported again at once, it adds only the few seconds that could have passed, not another minute
	player.expect(http.StatusOK, player.form(http.MethodPost, "/api/v1/play_time", url.Values{"rom": {long.ID}, "seconds": {"60"}}))
	player.expect(http.StatusBadRequest, player.form(http.MethodPost, "/api/v1/play_time", url.Values{"rom": {long.ID}, "seconds": {"soon"}}))

	var own statsAnswer
	player.expectJSON(http.StatusOK, &own, player.get("/api/v1/users/current/stats"))
	if own.PlaySeconds < 60 || own.PlaySeconds > 66 {
		t.Fatalf("playtime %d, want a minute and at most a few seconds more", own.PlaySeconds)
	}
	if own.GamesStarted != 3 || own.GamesPlayed != 2 {
		t.Fatalf("started %d and played %d, want 3 and 2", own.GamesStarted, own.GamesPlayed)
	}
	if len(own.MostPlayed) != 2 || own.MostPlayed[0].Rom.ID != long.ID || own.MostPlayed[0].Launches != 2 {
		t.Fatalf("most played: %+v", own.MostPlayed)
	}
	if own.LastPlayedAt == nil || len(own.Consoles) != 1 || own.Consoles[0].Name != "nes" {
		t.Fatalf("last played %v, consoles %+v", own.LastPlayedAt, own.Consoles)
	}
	if len(own.Genres) != 2 || own.Genres[0].Name != "Action" || own.Genres[0].Seconds != own.PlaySeconds {
		t.Fatalf("genres: %+v", own.Genres)
	}

	// Taking a game off the play history leaves the stats as they were
	player.expect(http.StatusOK, player.send(http.MethodDelete, "/api/v1/roms/"+long.ID+"/launch_records", "", nil))
	var after statsAnswer
	player.expectJSON(http.StatusOK, &after, player.get("/api/v1/users/current/stats"))
	if after.GamesStarted != 3 || after.PlaySeconds != own.PlaySeconds {
		t.Fatalf("clearing the history changed the stats: %+v", after)
	}

	// An admin sees anyone's; no one else sees another's
	var seen statsAnswer
	admin.expectJSON(http.StatusOK, &seen, admin.get("/api/v1/users/"+player.id+"/stats"))
	if seen.PlaySeconds != own.PlaySeconds {
		t.Fatalf("the admin sees %d seconds, the player %d", seen.PlaySeconds, own.PlaySeconds)
	}
	other.expect(http.StatusForbidden, other.get("/api/v1/users/"+player.id+"/stats"))
	var none statsAnswer
	other.expectJSON(http.StatusOK, &none, other.get("/api/v1/users/"+other.id+"/stats"))
	if none.GamesStarted != 0 || none.MostPlayed == nil {
		t.Fatalf("an account that never played: %+v", none)
	}
}
