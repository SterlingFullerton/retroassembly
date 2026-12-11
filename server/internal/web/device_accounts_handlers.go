package web

import (
	"net/http"
	"strings"
	"time"

	"retroassembly/server/internal/auth"
	"retroassembly/server/internal/library"
)

// Several accounts can be signed in on one browser. The one in use has the token cookie, as ever; the others' sessions
// wait in a second cookie, which scripts can't read either and which is sent only to the addresses below. A session
// that waits there is parked: it signs in to nothing, even copied into the token cookie by hand, until the server
// switches to it, which asks for the account's password when the account wants that.
const (
	keptCookie = "accounts"
	// Only what lists, adds, switches and signs out accounts is sent the other accounts' sessions
	keptCookiePath = "/api/v1/auth"
)

// keptTokens are the tokens of the other accounts signed in on the browser, as its cookie lists them
func keptTokens(r *http.Request) []string {
	cookie, err := r.Cookie(keptCookie)
	if err != nil || cookie.Value == "" {
		return nil
	}
	tokens := strings.Split(cookie.Value, ".")
	if len(tokens) > auth.MaxDeviceAccounts {
		tokens = tokens[:auth.MaxDeviceAccounts]
	}
	return tokens
}

// setKeptCookie gives the browser the other accounts' sessions to keep, until the last of them expires, or nothing to
// keep any more
func setKeptCookie(w http.ResponseWriter, r *http.Request, sessions []auth.KeptSession) {
	if len(sessions) == 0 {
		http.SetCookie(w, &http.Cookie{MaxAge: -1, Name: keptCookie, Path: keptCookiePath})
		return
	}
	var expires time.Time
	tokens := make([]string, 0, len(sessions))
	for _, session := range sessions {
		tokens = append(tokens, session.Token)
		if session.ExpiresAt.After(expires) {
			expires = session.ExpiresAt
		}
	}
	http.SetCookie(w, &http.Cookie{
		Expires:  expires,
		HttpOnly: true,
		Name:     keptCookie,
		Path:     keptCookiePath,
		SameSite: http.SameSiteLaxMode,
		Secure:   isSecure(r),
		Value:    strings.Join(tokens, "."),
	})
}

// cookieSession is the session the browser is signed in with by its cookie, or nothing: for a request signed in some
// other way, as with a token in its Authorization header, there's no cookie to set aside
func (s *Server) cookieSession(r *http.Request) (*auth.KeptSession, error) {
	current := stateOf(r)
	cookie, err := r.Cookie("token")
	if current.user == nil || err != nil || cookie.Value != current.token {
		return nil, nil
	}
	sessions, err := auth.KeptSessions(r.Context(), s.database, []string{current.token}, s.authMode)
	if err != nil || len(sessions) == 0 {
		return nil, err
	}
	return &sessions[0], nil
}

// otherSessions are the good sessions of the other accounts signed in on the browser: not the account in use, which
// has the token cookie
func (s *Server) otherSessions(r *http.Request) ([]auth.KeptSession, error) {
	tokens := keptTokens(r)
	if len(tokens) == 0 {
		return nil, nil
	}
	sessions, err := auth.KeptSessions(r.Context(), s.database, tokens, s.authMode)
	if err != nil {
		return nil, err
	}
	current := stateOf(r)
	others := sessions[:0]
	for _, session := range sessions {
		if current.user == nil || session.Account.ID != current.user.ID {
			others = append(others, session)
		}
	}
	if len(others) > auth.MaxDeviceAccounts-1 {
		others = others[:auth.MaxDeviceAccounts-1]
	}
	return others, nil
}

func withoutAccount(sessions []auth.KeptSession, userID string) (rest []auth.KeptSession, found *auth.KeptSession) {
	for index, session := range sessions {
		if session.Account.ID == userID {
			found = &sessions[index]
			continue
		}
		rest = append(rest, session)
	}
	return rest, found
}

// GET /api/v1/auth/accounts: the accounts signed in on this browser, the one in use first. Open to a browser that's
// signed out of the one it used, which may still go back to another
func (s *Server) deviceAccounts(w http.ResponseWriter, r *http.Request) {
	others, err := s.otherSessions(r)
	if err != nil {
		writeError(w, err)
		return
	}
	accounts := []auth.DeviceAccount{}
	if current := stateOf(r); current.user != nil {
		own, err := auth.KeptSessions(r.Context(), s.database, []string{current.token}, s.authMode)
		if err != nil {
			writeError(w, err)
			return
		}
		for _, session := range own {
			session.Account.Current = true
			accounts = append(accounts, session.Account)
		}
	}
	for _, session := range others {
		accounts = append(accounts, session.Account)
	}
	// Sessions that ended elsewhere, or expired, are dropped from the browser too
	if len(others) != len(keptTokens(r)) {
		setKeptCookie(w, r, others)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, accounts)
}

// POST /api/v1/auth/switch: another account signed in on this browser becomes the one in use, and the one that was
// waits in its place. An account that asks for its password before that is given it here
func (s *Server) switchAccount(w http.ResponseWriter, r *http.Request) {
	values, ok := form(w, r, "userId")
	if !ok {
		return
	}
	others, err := s.otherSessions(r)
	if err != nil {
		writeError(w, err)
		return
	}
	rest, target := withoutAccount(others, values["userId"])
	if target == nil {
		writeMessage(w, http.StatusNotFound, "That account isn't signed in on this device")
		return
	}
	if target.Account.Locked {
		value, _ := field(r.PostForm, "password")
		password, _ := value.(string)
		if password == "" {
			writeMessage(w, http.StatusUnauthorized, "Password required")
			return
		}
		end, err := s.signIns.begin(clientAddress(r), target.Account.Username)
		if err != nil {
			writeError(w, err)
			return
		}
		err = auth.CheckPassword(r.Context(), s.database, target.Account.ID, password)
		end(outcomeOf(err))
		if err != nil {
			writeError(w, err)
			return
		}
	}
	own, err := s.cookieSession(r)
	if err != nil {
		writeError(w, err)
		return
	}
	from := ""
	if own != nil {
		from = own.Token
		rest = append([]auth.KeptSession{*own}, rest...)
	}
	if err := auth.SwitchSession(r.Context(), s.database, from, target.Token); err != nil {
		writeError(w, err)
		return
	}
	setSessionCookie(w, r, target.Token, target.ExpiresAt)
	setKeptCookie(w, r, rest)
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

// DELETE /api/v1/auth/accounts/{id}: another account signed in on this browser is signed out of it. Anyone at the
// browser may: it only ever takes access away
func (s *Server) removeDeviceAccount(w http.ResponseWriter, r *http.Request) {
	others, err := s.otherSessions(r)
	if err != nil {
		writeError(w, err)
		return
	}
	rest, target := withoutAccount(others, r.PathValue("id"))
	if target == nil {
		writeMessage(w, http.StatusNotFound, "That account isn't signed in on this device")
		return
	}
	if err := auth.InvalidateSession(r.Context(), s.database, target.Token); err != nil {
		writeError(w, err)
		return
	}
	setKeptCookie(w, r, rest)
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

// DELETE /api/v1/auth/accounts: every account signed in on this browser is signed out of it, the one in use too
func (s *Server) removeDeviceAccounts(w http.ResponseWriter, r *http.Request) {
	tokens := keptTokens(r)
	if cookie, err := r.Cookie("token"); err == nil {
		tokens = append(tokens, cookie.Value)
	}
	for _, token := range tokens {
		if err := auth.InvalidateSession(r.Context(), s.database, token); err != nil {
			writeError(w, err)
			return
		}
	}
	http.SetCookie(w, &http.Cookie{MaxAge: -1, Name: "token", Path: "/"})
	setKeptCookie(w, r, nil)
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

// PUT /api/v1/auth/switch_lock: whether switching to the signed-in user's account asks for its password
func (s *Server) setSwitchLock(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	values, ok := form(w, r, "locked")
	if !ok {
		return
	}
	if values["locked"] != "true" && values["locked"] != "false" {
		writeMessage(w, http.StatusBadRequest, "locked must be true or false")
		return
	}
	if err := auth.SetSwitchLock(r.Context(), s.database, scope.User, values["locked"] == "true"); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"locked": values["locked"] == "true"})
}

// addingAccount tells whether a sign-in is one more account for a browser already signed in, rather than the sign-in
// that replaces its session, and refuses one account too many. Signing in again to the account in use, or to one
// that's waiting, takes no new place
func (s *Server) addingAccount(r *http.Request, username string, others []auth.KeptSession) (bool, error) {
	if value, _ := field(r.PostForm, "add"); value != "true" {
		return false, nil
	}
	own, err := s.cookieSession(r)
	if err != nil || own == nil {
		return false, err
	}
	username = strings.TrimSpace(username)
	if strings.EqualFold(own.Account.Username, username) {
		return false, nil
	}
	held := 1
	for _, session := range others {
		if !strings.EqualFold(session.Account.Username, username) {
			held++
		}
	}
	if held >= auth.MaxDeviceAccounts {
		return false, errTooManyAccounts
	}
	return true, nil
}

// keepSignedIn finishes a sign-in on a browser that may have other accounts: a session the browser already kept for
// the account signed in to ends, as the new one replaces it, and, when adding, the session that was in use waits with
// the others instead of ending
func (s *Server) keepSignedIn(w http.ResponseWriter, r *http.Request, session *auth.Session, adding bool, others []auth.KeptSession) error {
	rest, replaced := withoutAccount(others, session.UserID)
	if replaced != nil {
		if err := auth.InvalidateSession(r.Context(), s.database, replaced.Token); err != nil {
			return err
		}
	}
	if adding {
		own, err := s.cookieSession(r)
		if err != nil {
			return err
		}
		if own != nil {
			if err := auth.SwitchSession(r.Context(), s.database, own.Token, ""); err != nil {
				return err
			}
			rest = append([]auth.KeptSession{*own}, rest...)
		}
	} else {
		s.endReplacedSession(r, session)
	}
	if replaced != nil || adding {
		setKeptCookie(w, r, rest)
	}
	return nil
}
