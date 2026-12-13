package web

import (
	"crypto/hmac"
	"crypto/sha1"
	"database/sql"
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"strconv"
	"time"

	"retroassembly/server/internal/db"
	"retroassembly/server/internal/failure"
	"retroassembly/server/internal/library"
	"retroassembly/server/internal/preference"
	"retroassembly/server/internal/together"
)

// Playing a game together: the server introduces the host's browser and a guest's, which then talk to each other
// directly (see the together package). Anyone signed in may host, and join any game listed

// How long a host's request for the guest's answer is held open before it's told to ask again. Short enough that
// nothing between the browser and the server gives up on it first
const answerWait = 20 * time.Second

func (s *Server) openInvitation(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	body, ok := readJSON(w, r)
	if !ok {
		return
	}
	object, _ := body.(preference.Object)
	var check validation
	offer, present := object["offer"]
	title, titlePresent := object["title"]
	controls, controlsPresent := object["controls"]
	core, corePresent := object["core"]
	platform, platformPresent := object["platform"]
	coreName, _ := check.OptionalString("core", core, corePresent, 0, 64)
	platformName, _ := check.OptionalString("platform", platform, platformPresent, 0, 64)
	invitation := together.Invitation{
		Controls:   check.String("controls", controls, controlsPresent, 0),
		Core:       coreName,
		Platform:   platformName,
		Host:       scope.User.Username,
		HostAvatar: avatarOf(scope.User),
		Offer:      check.String("offer", offer, present, 1),
		Title:      check.String("title", title, titlePresent, 0),
	}
	rom, romPresent := object["rom"]
	romID, _ := check.OptionalString("rom", rom, romPresent, 0, 64)
	if check.Failed(w) {
		return
	}
	// A console of a linked DS game, for the guest to bring their own save of its game to
	if romID != "" {
		game, err := s.libraryGame(r, scope, romID)
		if err != nil {
			writeError(w, err)
			return
		}
		invitation.Game = game
	}
	code, err := s.together.Open(scope.User.ID, invitation)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"code": code})
}

func (s *Server) findInvitation(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if id, isNAS := nasGameID(r.PathValue("code")); isNAS {
		s.findNASInvitation(w, r, scope, r.PathValue("code"), id)
		return
	}
	invitation, err := s.together.Find(r.PathValue("code"), guestOf(scope))
	if err != nil {
		writeError(w, err)
		return
	}
	if invitation.Game == nil {
		writeJSON(w, http.StatusOK, invitation)
		return
	}
	// A console of a linked DS game: the guest's own copy of its game, whose save they bring, or none
	own, err := s.ownCopy(r, scope, *invitation.Game)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		together.Invitation
		Save linkedSave `json:"save"`
	}{invitation, linkedSave{Rom: own}})
}

// linkedSave is what a guest joining a console of a linked DS game is told about their save of it: their own copy of
// the game, whose save the console starts from and which keeps what they play, or none, to play from a blank save that
// isn't kept
type linkedSave struct {
	Rom string `json:"rom,omitempty"`
}

var errNoSuchGame = failure.New(http.StatusNotFound, "No such game")

// libraryGame is a game in the library, by its id
func (s *Server) libraryGame(r *http.Request, scope library.Scope, rom string) (*together.Game, error) {
	var game together.Game
	err := scope.Database.QueryRowContext(r.Context(),
		`SELECT file_id, file_name, platform FROM roms WHERE user_id = ? AND id = ? AND status = ? LIMIT 1`,
		scope.LibraryOwnerID, rom, db.StatusNormal).Scan(&game.FileID, &game.FileName, &game.Platform)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNoSuchGame
	}
	if err != nil {
		return nil, err
	}
	return &game, nil
}

// ownCopy is a player's own copy of a game, as its friend joining a linked game finds it (see giveFriendSave): the same
// file in the library, or one by the same name for the same console. "" for none
func (s *Server) ownCopy(r *http.Request, scope library.Scope, game together.Game) (string, error) {
	var rom string
	err := scope.Database.QueryRowContext(r.Context(),
		`SELECT id FROM roms WHERE user_id = ? AND status = ? AND platform = ? AND (file_id = ? OR file_name = ?)
		ORDER BY file_id = ? DESC LIMIT 1`,
		scope.LibraryOwnerID, db.StatusNormal, game.Platform, game.FileID, game.FileName, game.FileID).Scan(&rom)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return rom, err
}

func (s *Server) answerInvitation(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	body, ok := readJSON(w, r)
	if !ok {
		return
	}
	object, _ := body.(preference.Object)
	var check validation
	value, present := object["answer"]
	answer := check.String("answer", value, present, 1)
	if check.Failed(w) {
		return
	}
	if id, isNAS := nasGameID(r.PathValue("code")); isNAS {
		// The place in a game on the NAS the answer is for, as its invitation gave it
		place, _ := object["place"].(string)
		s.answerNASInvitation(w, r, scope, id, place, answer)
		return
	}
	restart, err := s.together.Answer(r.PathValue("code"), guestOf(scope), answer)
	if err != nil {
		writeError(w, err)
		return
	}
	// The token for making the connection again, should it be lost (see restartOffer)
	if restart == "" {
		writeJSON(w, http.StatusOK, true)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"restart": restart})
}

// guestOf is the signed-in user as the guest of a game
func guestOf(scope library.Scope) together.Guest {
	return together.Guest{ID: scope.User.ID, Name: scope.User.Username}
}

// The host asks for the guest's answer and is kept waiting for it: answered as soon as it arrives, with the guest's
// username, or with null after a while, to ask again
func (s *Server) invitationAnswer(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	answered, err := s.together.WaitForAnswer(r.Context(), r.PathValue("code"), scope.User.ID, answerWait)
	if err != nil {
		writeError(w, err)
		return
	}
	if answered.Answer == "" {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	reply := map[string]string{"answer": answered.Answer, "guest": answered.Guest.Name}
	if answered.Restart != "" {
		reply["restart"] = answered.Restart
	}
	writeJSON(w, http.StatusOK, reply)
}

// A host and their guest who lost their connection make it again through these, by the token each was given as the
// guest answered (see the together package's restart.go). The host leaves a new offer, the guest waits for it and
// answers it, and the host waits for the answer: each wait is held open like the host's wait for the first answer

// round is an offer's number, as the request's query gives it under `name`
func round(w http.ResponseWriter, r *http.Request, name string) (int, bool) {
	var check validation
	text := r.URL.Query().Get(name)
	number, _ := check.OptionalInt(name, text, text != "", 0)
	if check.Failed(w) {
		return 0, false
	}
	return int(number), true
}

func (s *Server) offerRestart(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	body, ok := readJSON(w, r)
	if !ok {
		return
	}
	object, _ := body.(preference.Object)
	var check validation
	value, present := object["offer"]
	offer := check.String("offer", value, present, 1)
	if check.Failed(w) {
		return
	}
	number, err := s.together.OfferRestart(r.PathValue("token"), scope.User.ID, offer)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"round": number})
}

func (s *Server) restartOffer(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	after, ok := round(w, r, "after")
	if !ok {
		return
	}
	offer, number, err := s.together.WaitForRestartOffer(r.Context(), r.PathValue("token"), scope.User.ID, after, answerWait)
	if err != nil {
		writeError(w, err)
		return
	}
	if offer == "" {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"offer": offer, "round": number})
}

func (s *Server) answerRestart(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	number, ok := round(w, r, "round")
	if !ok {
		return
	}
	body, ok := readJSON(w, r)
	if !ok {
		return
	}
	object, _ := body.(preference.Object)
	var check validation
	value, present := object["answer"]
	answer := check.String("answer", value, present, 1)
	if check.Failed(w) {
		return
	}
	if err := s.together.AnswerRestart(r.PathValue("token"), scope.User.ID, number, answer); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, true)
}

func (s *Server) restartAnswer(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	number, ok := round(w, r, "round")
	if !ok {
		return
	}
	answer, err := s.together.WaitForRestartAnswer(r.Context(), r.PathValue("token"), scope.User.ID, number, answerWait)
	if err != nil {
		writeError(w, err)
		return
	}
	if answer == "" {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"answer": answer})
}

// Whether the mailbox is still there, at once: the host asks of a guest it hasn't heard from in a while
func (s *Server) hasRestart(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if !s.together.HasRestart(r.PathValue("token"), scope.User.ID) {
		writeError(w, together.ErrNoRestart)
		return
	}
	writeJSON(w, http.StatusOK, true)
}

func (s *Server) closeRestart(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	s.together.CloseRestart(r.PathValue("token"), scope.User.ID)
	writeJSON(w, http.StatusOK, nil)
}

func (s *Server) closeInvitation(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	s.together.Close(r.PathValue("code"), scope.User.ID)
	writeJSON(w, http.StatusOK, nil)
}

// The games anyone signed in may join: those people are sharing, then those running on the NAS
func (s *Server) listInvitations(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	writeJSON(w, http.StatusOK, append(s.together.List(), s.nasListings(r.Context(), scope.User.ID)...))
}

// The address the request came from, as the server sees it. Two browsers that both reach the server can usually reach
// each other at these addresses, which a browser won't tell its own page; each asks here for its own. Behind a reverse
// proxy, it's the address the proxy says, when the proxy is trusted (TRUSTED_PROXIES)
// How long a relay login handed out with an address lasts: long enough for any game played together
const relayLoginLife = 12 * time.Hour

// An ICE server as a browser's RTCPeerConnection takes it
type iceServer struct {
	Credential string   `json:"credential"`
	URLs       []string `json:"urls"`
	Username   string   `json:"username"`
}

// The address the browser reaches the server from, and the relay to fall back on (see config.TURN) with a login for it
// that lasts relayLoginLife: the relay's shared-secret logins, a username that's when it runs out and a password that's
// that signed with the secret
func (s *Server) ownAddress(w http.ResponseWriter, r *http.Request, _ library.Scope) {
	address := clientAddress(r)
	if net.ParseIP(address) == nil {
		address = ""
	}
	iceServers := []iceServer{}
	if relay := s.config.TURN; relay.Secret != "" && len(relay.URLs) > 0 {
		username := strconv.FormatInt(time.Now().Add(relayLoginLife).Unix(), 10)
		signature := hmac.New(sha1.New, []byte(relay.Secret))
		signature.Write([]byte(username))
		iceServers = append(iceServers, iceServer{
			Credential: base64.StdEncoding.EncodeToString(signature.Sum(nil)),
			URLs:       relay.URLs,
			Username:   username,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"address": address, "iceServers": iceServers})
}
