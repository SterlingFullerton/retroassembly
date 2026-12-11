package web

import (
	"net/http"
	"testing"
)

type savedGames struct {
	Games []struct {
		FileName  string `json:"fileName"`
		GameSaves int    `json:"gameSaves"`
		ID        string `json:"id"`
		InLibrary bool   `json:"inLibrary"`
		Platform  string `json:"platform"`
		Size      int64  `json:"size"`
		Snapshots int    `json:"snapshots"`
		Title     string `json:"title"`
	} `json:"games"`
	Quota int64 `json:"quota"`
	Used  int64 `json:"used"`
}

// A player's saves by game: counted and sized, a removed game's among them, downloaded and deleted a game at a time,
// and nobody else's shown or touched
func TestSavedGames(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	quest := player.addGame("Quest (USA).nes")
	racer := player.addGame("Racer (USA).nes")
	player.addGame("Untouched (USA).nes")

	var saves savedGames
	player.expectJSON(http.StatusOK, &saves, player.get("/api/v1/saves"))
	if len(saves.Games) != 0 || saves.Used != 0 {
		t.Fatalf("with no saves: %+v", saves)
	}

	player.expect(http.StatusOK, player.sendGameSave(quest.ID, "fceumm", "quest save"))
	player.expect(http.StatusOK, player.sendGameSave(quest.ID, "fceumm", "quest save two"))
	player.expect(http.StatusOK, player.saveState(quest.ID, "manual", ""))
	player.expect(http.StatusOK, player.saveState(racer.ID, "manual", ""))
	other.expect(http.StatusOK, other.sendGameSave(quest.ID, "fceumm", "another's save"))

	player.expectJSON(http.StatusOK, &saves, player.get("/api/v1/saves"))
	if len(saves.Games) != 2 {
		t.Fatalf("two games with saves: %+v", saves)
	}
	found := map[string]int{}
	for index, game := range saves.Games {
		found[game.ID] = index
		if !game.InLibrary || game.Platform != "nes" {
			t.Fatalf("a game of the library: %+v", game)
		}
	}
	questSaves := saves.Games[found[quest.ID]]
	wantSize := int64(len("quest save") + len("quest save two") + len("state of "+quest.ID) + len("thumbnail"))
	if questSaves.GameSaves != 2 || questSaves.Snapshots != 1 || questSaves.Size != wantSize ||
		questSaves.FileName != "Quest (USA).nes" || questSaves.Title == "" {
		t.Fatalf("quest: %+v, want size %d", questSaves, wantSize)
	}
	if racerSaves := saves.Games[found[racer.ID]]; racerSaves.GameSaves != 0 || racerSaves.Snapshots != 1 {
		t.Fatalf("racer: %+v", racerSaves)
	}
	if saves.Used < wantSize {
		t.Fatalf("used %d, less than one game's %d", saves.Used, wantSize)
	}
	used := saves.Used

	// A game removed from the library keeps its saves: they're still listed, counted, and downloaded
	player.expect(http.StatusOK, player.send(http.MethodDelete, "/api/v1/roms?ids="+quest.ID, "", nil))
	player.expectJSON(http.StatusOK, &saves, player.get("/api/v1/saves"))
	if len(saves.Games) != 2 || saves.Used != used {
		t.Fatalf("after the game was removed: %+v", saves)
	}
	for _, game := range saves.Games {
		if game.ID == quest.ID && (game.InLibrary || game.GameSaves != 2 || game.Snapshots != 1) {
			t.Fatalf("the removed game: %+v", game)
		}
		if game.ID == racer.ID && !game.InLibrary {
			t.Fatalf("the game that stayed: %+v", game)
		}
	}
	player.expect(http.StatusOK, player.get("/api/v1/roms/"+quest.ID+"/saves_backup"))
	// So are its snapshots, one at a time; a game there never was has none
	var snapshots []struct {
		ID   string `json:"id"`
		Type string `json:"type"`
	}
	player.expectJSON(http.StatusOK, &snapshots, player.get("/api/v1/saves/"+quest.ID+"/snapshots"))
	if len(snapshots) != 1 || snapshots[0].Type != "manual" {
		t.Fatalf("the removed game's snapshots: %+v", snapshots)
	}
	other.expectJSON(http.StatusOK, &snapshots, other.get("/api/v1/saves/"+quest.ID+"/snapshots"))
	if len(snapshots) != 0 {
		t.Fatalf("another player's view of them: %+v", snapshots)
	}
	player.expect(http.StatusNotFound, player.get("/api/v1/saves/nothing/snapshots"))

	// Deleting a game's saves deletes the player's own, and only those
	other.expect(http.StatusNotFound, other.send(http.MethodDelete, "/api/v1/saves/"+racer.ID, "", nil))
	var deleted struct {
		GameSaves int `json:"gameSaves"`
		Snapshots int `json:"snapshots"`
	}
	player.expectJSON(http.StatusOK, &deleted, player.send(http.MethodDelete, "/api/v1/saves/"+quest.ID, "", nil))
	if deleted.GameSaves != 2 || deleted.Snapshots != 1 {
		t.Fatalf("deleted: %+v", deleted)
	}
	player.expect(http.StatusNotFound, player.send(http.MethodDelete, "/api/v1/saves/"+quest.ID, "", nil))
	player.expectJSON(http.StatusOK, &saves, player.get("/api/v1/saves"))
	if len(saves.Games) != 1 || saves.Games[0].ID != racer.ID || saves.Used != used-wantSize {
		t.Fatalf("after the delete: %+v, used was %d", saves, used)
	}
	other.expectJSON(http.StatusOK, &saves, other.get("/api/v1/saves"))
	if len(saves.Games) != 1 || saves.Games[0].ID != quest.ID || saves.Games[0].GameSaves != 1 || saves.Games[0].InLibrary {
		t.Fatalf("another player's saves: %+v", saves)
	}
}

// Cleaning up snapshots deletes a game's automatic ones past the newest three, a game at a time or all at once, and
// leaves those made by hand, the game's own saves, and everyone else's
func TestOlderSnapshots(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	other := api.register(t, "other")
	quest := player.addGame("Quest (USA).nes")
	racer := player.addGame("Racer (USA).nes")

	for range 5 {
		player.expect(http.StatusOK, player.saveState(quest.ID, "auto", ""))
		player.expect(http.StatusOK, player.saveState(racer.ID, "auto", ""))
		other.expect(http.StatusOK, other.saveState(quest.ID, "auto", ""))
	}
	for range 4 {
		player.expect(http.StatusOK, player.saveState(quest.ID, "manual", ""))
	}
	player.expect(http.StatusOK, player.sendGameSave(quest.ID, "fceumm", "quest save"))

	type older struct {
		Games []struct {
			ID                 string `json:"id"`
			OlderSnapshots     int    `json:"olderSnapshots"`
			OlderSnapshotsSize int64  `json:"olderSnapshotsSize"`
			Snapshots          int    `json:"snapshots"`
			GameSaves          int    `json:"gameSaves"`
		} `json:"games"`
		Used int64 `json:"used"`
	}
	list := func(user *apiUser) map[string][3]int {
		var saves older
		user.expectJSON(http.StatusOK, &saves, user.get("/api/v1/saves"))
		byGame := map[string][3]int{}
		for _, game := range saves.Games {
			byGame[game.ID] = [3]int{game.Snapshots, game.OlderSnapshots, game.GameSaves}
			if want := int64(game.OlderSnapshots * len("state of "+game.ID+"thumbnail")); game.OlderSnapshotsSize != want {
				t.Fatalf("older size %d, want %d", game.OlderSnapshotsSize, want)
			}
		}
		return byGame
	}
	if got := list(player); got[quest.ID] != [3]int{9, 2, 1} || got[racer.ID] != [3]int{5, 2, 0} {
		t.Fatalf("before: %+v", got)
	}

	var deleted struct {
		Size      int64 `json:"size"`
		Snapshots int   `json:"snapshots"`
	}
	player.expectJSON(http.StatusOK, &deleted, player.send(http.MethodDelete, "/api/v1/older_snapshots?rom="+quest.ID, "", nil))
	if deleted.Snapshots != 2 || deleted.Size != int64(2*len("state of "+quest.ID+"thumbnail")) {
		t.Fatalf("deleted of one game: %+v", deleted)
	}
	if got := list(player); got[quest.ID] != [3]int{7, 0, 1} || got[racer.ID] != [3]int{5, 2, 0} {
		t.Fatalf("after one game: %+v", got)
	}

	player.expectJSON(http.StatusOK, &deleted, player.send(http.MethodDelete, "/api/v1/older_snapshots", "", nil))
	if deleted.Snapshots != 2 {
		t.Fatalf("deleted of every game: %+v", deleted)
	}
	if got := list(player); got[quest.ID] != [3]int{7, 0, 1} || got[racer.ID] != [3]int{3, 0, 0} {
		t.Fatalf("after every game: %+v", got)
	}
	player.expectJSON(http.StatusOK, &deleted, player.send(http.MethodDelete, "/api/v1/older_snapshots", "", nil))
	if deleted.Snapshots != 0 {
		t.Fatalf("nothing left to delete: %+v", deleted)
	}
	if got := list(other); got[quest.ID] != [3]int{5, 2, 0} {
		t.Fatalf("another player's snapshots: %+v", got)
	}
}
