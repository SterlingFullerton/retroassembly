package web

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"net"
	"net/http"
	"strconv"
	"testing"
	"time"
)

func TestPlayingTogether(t *testing.T) {
	api := newAPI(t)
	host := api.register(t, "host")
	guest := api.register(t, "guest")
	other := api.register(t, "other")

	var opened struct {
		Code string `json:"code"`
	}
	invitation := map[string]string{
		"controls": "nes", "core": "fceumm", "offer": "the offer", "platform": "nes", "title": "Balloon Fight",
	}
	host.expectJSON(http.StatusOK, &opened, host.json(http.MethodPost, "/api/v1/play_together/invitations", invitation))
	if len(opened.Code) != 6 {
		t.Fatalf("code %q", opened.Code)
	}
	path := "/api/v1/play_together/invitations/" + opened.Code

	// An invitation needs an offer
	host.expect(http.StatusBadRequest, host.json(http.MethodPost, "/api/v1/play_together/invitations", map[string]string{"title": "No offer"}))

	var found map[string]string
	guest.expectJSON(http.StatusOK, &found, guest.get(path))
	if found["offer"] != "the offer" || found["title"] != "Balloon Fight" || found["controls"] != "nes" ||
		found["platform"] != "nes" || found["core"] != "fceumm" {
		t.Fatalf("found %+v", found)
	}
	guest.expect(http.StatusNotFound, guest.get("/api/v1/play_together/invitations/NOSUCH"))
	// Found, the game is the guest's to join: no one else is given the host's offer
	other.expect(http.StatusConflict, other.get(path))

	guest.expect(http.StatusBadRequest, guest.json(http.MethodPost, path+"/answer", map[string]string{}))
	var joined map[string]string
	guest.expectJSON(http.StatusOK, &joined, guest.json(http.MethodPost, path+"/answer", map[string]string{"answer": "the answer"}))
	// With the token for making the connection again, should it be lost
	restart := joined["restart"]
	if restart == "" {
		t.Fatalf("joined %+v", joined)
	}
	// Only one guest joins
	other.expect(http.StatusConflict, other.json(http.MethodPost, path+"/answer", map[string]string{"answer": "another"}))

	// Only the host collects the answer
	other.expect(http.StatusNotFound, other.get(path+"/answer"))
	var answered map[string]string
	host.expectJSON(http.StatusOK, &answered, host.get(path+"/answer"))
	// With who joined
	if answered["answer"] != "the answer" || answered["guest"] != "guest" || answered["restart"] != restart {
		t.Fatalf("answer %+v", answered)
	}
	// Collected, the invitation is gone
	guest.expect(http.StatusNotFound, guest.get(path))

	// A game is shown to everyone signed in, with its host's name
	var listed []map[string]string
	host.expectJSON(http.StatusOK, &opened, host.json(http.MethodPost, "/api/v1/play_together/invitations", invitation))
	guest.expectJSON(http.StatusOK, &listed, guest.get("/api/v1/play_together/invitations"))
	if len(listed) != 1 || listed[0]["code"] != opened.Code || listed[0]["host"] != "host" || listed[0]["title"] != "Balloon Fight" ||
		listed[0]["offer"] != "" {
		t.Fatalf("listed %+v", listed)
	}

	// Each browser is told the address it reaches the server from
	var own ownAddressAnswer
	guest.expectJSON(http.StatusOK, &own, guest.get("/api/v1/play_together/address"))
	if net.ParseIP(own.Address) == nil || own.ICEServers == nil || len(own.ICEServers) != 0 {
		t.Fatalf("address %+v, or a relay though none is set", own)
	}

	// A host withdraws their own invitation; someone else's request to changes nothing
	host.expectJSON(http.StatusOK, &opened, host.json(http.MethodPost, "/api/v1/play_together/invitations", invitation))
	path = "/api/v1/play_together/invitations/" + opened.Code
	other.expect(http.StatusOK, other.send(http.MethodDelete, path, "", nil))
	guest.expect(http.StatusOK, guest.get(path))
	host.expect(http.StatusOK, host.send(http.MethodDelete, path, "", nil))
	guest.expect(http.StatusNotFound, guest.get(path))
}

// What the server tells a browser of its own address, and of the relay
type ownAddressAnswer struct {
	Address    string `json:"address"`
	ICEServers []struct {
		Credential string   `json:"credential"`
		URLs       []string `json:"urls"`
		Username   string   `json:"username"`
	} `json:"iceServers"`
}

// With a relay set, each browser is handed a login for it: a username that's when it runs out, half a day on, and a
// password that's the username signed with the secret the relay shares, as coturn's use-auth-secret checks it
// A host and guest who lost their connection make it again: the host leaves an offer, the guest collects and answers
// it, and the host collects the answer. No one else is given either, or may send one
func TestReconnecting(t *testing.T) {
	api := newAPI(t)
	host := api.register(t, "host")
	guest := api.register(t, "guest")
	other := api.register(t, "other")

	var opened struct {
		Code string `json:"code"`
	}
	host.expectJSON(http.StatusOK, &opened, host.json(http.MethodPost, "/api/v1/play_together/invitations",
		map[string]string{"controls": "nes", "offer": "the offer", "title": "Balloon Fight"}))
	var joined map[string]string
	guest.get("/api/v1/play_together/invitations/" + opened.Code)
	guest.expectJSON(http.StatusOK, &joined, guest.json(http.MethodPost,
		"/api/v1/play_together/invitations/"+opened.Code+"/answer", map[string]string{"answer": "the answer"}))
	path := "/api/v1/play_together/restarts/" + joined["restart"]

	host.expect(http.StatusBadRequest, host.json(http.MethodPost, path+"/offer", map[string]string{}))
	guest.expect(http.StatusNotFound, guest.json(http.MethodPost, path+"/offer", map[string]string{"offer": "an offer"}))
	other.expect(http.StatusNotFound, other.json(http.MethodPost, path+"/offer", map[string]string{"offer": "an offer"}))
	var offered struct {
		Round int `json:"round"`
	}
	host.expectJSON(http.StatusOK, &offered, host.json(http.MethodPost, path+"/offer", map[string]string{"offer": "offer 1"}))
	if offered.Round != 1 {
		t.Fatalf("offered %+v", offered)
	}

	other.expect(http.StatusNotFound, other.get(path+"/offer?after=0"))
	guest.expect(http.StatusBadRequest, guest.get(path+"/offer?after=x"))
	var offer struct {
		Offer string `json:"offer"`
		Round int    `json:"round"`
	}
	guest.expectJSON(http.StatusOK, &offer, guest.get(path+"/offer?after=0"))
	if offer.Offer != "offer 1" || offer.Round != 1 {
		t.Fatalf("offer %+v", offer)
	}

	other.expect(http.StatusNotFound, other.json(http.MethodPost, path+"/answer?round=1", map[string]string{"answer": "an answer"}))
	guest.expect(http.StatusConflict, guest.json(http.MethodPost, path+"/answer?round=2", map[string]string{"answer": "an answer"}))
	guest.expect(http.StatusOK, guest.json(http.MethodPost, path+"/answer?round=1", map[string]string{"answer": "answer 1"}))
	guest.expect(http.StatusNotFound, guest.get(path+"/answer?round=1"))
	var answer map[string]string
	host.expectJSON(http.StatusOK, &answer, host.get(path+"/answer?round=1"))
	if answer["answer"] != "answer 1" {
		t.Fatalf("answer %+v", answer)
	}

	// Either of them closes it once they stop playing together; someone else's request changes nothing
	other.expect(http.StatusOK, other.send(http.MethodDelete, path, "", nil))
	host.expect(http.StatusOK, host.json(http.MethodPost, path+"/offer", map[string]string{"offer": "offer 2"}))
	// Whether it's still there is told the pair at once, and no one else
	host.expect(http.StatusOK, host.get(path))
	guest.expect(http.StatusOK, guest.get(path))
	other.expect(http.StatusNotFound, other.get(path))
	guest.expect(http.StatusOK, guest.send(http.MethodDelete, path, "", nil))
	host.expect(http.StatusNotFound, host.json(http.MethodPost, path+"/offer", map[string]string{"offer": "offer 3"}))
	host.expect(http.StatusNotFound, host.get(path))
}

func TestRelayLogins(t *testing.T) {
	t.Setenv("TURN_SECRET", "shared secret")
	t.Setenv("TURN_URLS", "turn:100.64.0.1:3478, turn:100.64.0.1:3478?transport=tcp")
	api := newAPI(t)
	user := api.register(t, "player")
	var own ownAddressAnswer
	user.expectJSON(http.StatusOK, &own, user.get("/api/v1/play_together/address"))
	if len(own.ICEServers) != 1 {
		t.Fatalf("relays %+v", own.ICEServers)
	}
	relay := own.ICEServers[0]
	if len(relay.URLs) != 2 || relay.URLs[0] != "turn:100.64.0.1:3478" || relay.URLs[1] != "turn:100.64.0.1:3478?transport=tcp" {
		t.Fatalf("urls %q", relay.URLs)
	}
	expires, err := strconv.ParseInt(relay.Username, 10, 64)
	if left := time.Until(time.Unix(expires, 0)); err != nil || left < 11*time.Hour || left > 13*time.Hour {
		t.Fatalf("username %q", relay.Username)
	}
	signature := hmac.New(sha1.New, []byte("shared secret"))
	signature.Write([]byte(relay.Username))
	if relay.Credential != base64.StdEncoding.EncodeToString(signature.Sum(nil)) {
		t.Fatalf("credential %q", relay.Credential)
	}
}

// A console of a linked DS game takes the guest's own save of its game: the guest is told their copy of it, or none
func TestLinkedConsoleSaves(t *testing.T) {
	api := newAPI(t)
	host := api.register(t, "host")
	guest := api.register(t, "guest")
	added := host.addGame("Kart (USA).nes")
	invite := func(rom string) (int, string) {
		var opened struct {
			Code string `json:"code"`
		}
		answer := host.json(http.MethodPost, "/api/v1/play_together/invitations", map[string]string{
			"controls": "nds", "core": "melondsds", "offer": "the offer", "platform": "nds", "rom": rom, "title": "Kart",
		})
		if answer.status != http.StatusOK {
			return answer.status, ""
		}
		host.expectJSON(http.StatusOK, &opened, answer)
		return answer.status, "/api/v1/play_together/invitations/" + opened.Code
	}
	type found struct {
		Offer string `json:"offer"`
		Save  *struct {
			Rom string `json:"rom"`
		} `json:"save"`
	}

	// A game not in the library isn't invited to
	if status, _ := invite("missing"); status != http.StatusNotFound {
		t.Fatalf("a missing game: %d", status)
	}

	_, path := invite(added.ID)
	var withGame found
	guest.expectJSON(http.StatusOK, &withGame, guest.get(path))
	if withGame.Offer != "the offer" || withGame.Save == nil || withGame.Save.Rom != added.ID {
		t.Fatalf("found %+v", withGame)
	}
	guest.expect(http.StatusOK, guest.json(http.MethodPost, path+"/answer", map[string]string{"answer": "the answer"}))

	// The game gone from the library, the guest plays from a blank save
	_, path = invite(added.ID)
	host.expect(http.StatusOK, host.send(http.MethodDelete, "/api/v1/roms/"+added.ID, "", nil))
	var withoutGame found
	guest.expectJSON(http.StatusOK, &withoutGame, guest.get(path))
	if withoutGame.Save == nil || withoutGame.Save.Rom != "" {
		t.Fatalf("found %+v", withoutGame)
	}

	// Another game shared isn't a linked console: nothing about saves
	var plain map[string]any
	var opened struct {
		Code string `json:"code"`
	}
	host.expectJSON(http.StatusOK, &opened, host.json(http.MethodPost, "/api/v1/play_together/invitations",
		map[string]string{"controls": "nes", "offer": "o", "title": "Balloon Fight"}))
	guest.expectJSON(http.StatusOK, &plain, guest.get("/api/v1/play_together/invitations/"+opened.Code))
	if _, has := plain["save"]; has {
		t.Fatalf("found %+v", plain)
	}
}
