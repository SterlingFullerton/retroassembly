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
	guest.expect(http.StatusOK, guest.json(http.MethodPost, path+"/answer", map[string]string{"answer": "the answer"}))
	// Only one guest joins
	other.expect(http.StatusConflict, other.json(http.MethodPost, path+"/answer", map[string]string{"answer": "another"}))

	// Only the host collects the answer
	other.expect(http.StatusNotFound, other.get(path+"/answer"))
	var answered map[string]string
	host.expectJSON(http.StatusOK, &answered, host.get(path+"/answer"))
	// With who joined
	if answered["answer"] != "the answer" || answered["guest"] != "guest" {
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
