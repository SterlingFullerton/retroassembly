package web

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"retroassembly/server/internal/auth"
)

type deviceAccount struct {
	Current  bool   `json:"current"`
	ID       string `json:"id"`
	Locked   bool   `json:"locked"`
	Username string `json:"username"`
}

// accounts are the accounts signed in on the browser, as its menu lists them
func (u *apiUser) accounts() []deviceAccount {
	u.t.Helper()
	var accounts []deviceAccount
	u.expectJSON(http.StatusOK, &accounts, u.get("/api/v1/auth/accounts"))
	return accounts
}

func (u *apiUser) expectAccounts(want ...string) []deviceAccount {
	u.t.Helper()
	accounts := u.accounts()
	names := make([]string, 0, len(accounts))
	for _, account := range accounts {
		name := account.Username
		if account.Current {
			name += " (current)"
		}
		if account.Locked {
			name += " (locked)"
		}
		names = append(names, name)
	}
	if strings.Join(names, ", ") != strings.Join(want, ", ") {
		u.t.Fatalf("accounts on the browser: %q, not %q", names, want)
	}
	return accounts
}

// who is the username the browser is signed in as, or nothing
func (u *apiUser) who() string {
	u.t.Helper()
	body := u.expect(http.StatusOK, u.get("/api/v1/users/current"))
	if len(body) == 0 {
		return ""
	}
	var user struct {
		Username string `json:"username"`
	}
	u.expectJSON(http.StatusOK, &user, response{body: body, status: http.StatusOK})
	return user.Username
}

// add signs in to one more account on a browser that's signed in already
func (u *apiUser) add(username string) response {
	return u.form(http.MethodPost, "/api/v1/auth/login",
		url.Values{"add": {"true"}, "password": {"password-" + username}, "username": {username}})
}

func (u *apiUser) switchTo(id, password string) response {
	values := url.Values{"userId": {id}}
	if password != "" {
		values.Set("password", password)
	}
	return u.form(http.MethodPost, "/api/v1/auth/switch", values)
}

// cookie is one of the browser's cookies, as it would send it to the account addresses; empty when it has none
func (u *apiUser) cookie(name string) string {
	u.t.Helper()
	address, err := url.Parse(u.api.app.URL + "/api/v1/auth/accounts")
	if err != nil {
		u.t.Fatal(err)
	}
	for _, cookie := range u.client.Jar.Cookies(address) {
		if cookie.Name == name {
			return cookie.Value
		}
	}
	return ""
}

// signsIn tells whether a token signs in to anything, sent as a browser's cookie and as a script's header
func (a *apiSetup) signsIn(t *testing.T, token string) bool {
	t.Helper()
	signedIn := false
	for _, carry := range []func(*http.Request){
		func(request *http.Request) { request.AddCookie(&http.Cookie{Name: "token", Value: token}) },
		func(request *http.Request) { request.Header.Set("Authorization", "Bearer "+token) },
	} {
		request, err := http.NewRequest(http.MethodGet, a.app.URL+"/api/v1/preference", nil)
		if err != nil {
			t.Fatal(err)
		}
		carry(request)
		answer, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		answer.Body.Close()
		signedIn = signedIn || answer.StatusCode == http.StatusOK
	}
	return signedIn
}

func (a *apiSetup) userID(t *testing.T, username string) string {
	t.Helper()
	var id string
	if err := a.database.QueryRow(`SELECT id FROM users WHERE username = ? AND status = 1`, username).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func (a *apiSetup) sessions(t *testing.T, username string) int {
	t.Helper()
	return a.count(t, `SELECT count(*) FROM sessions WHERE user_id = ? AND status = 1`, a.userID(t, username))
}

func TestAnAccountIsAddedBesideTheOneInUse(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	adminToken := browser.cookie("token")
	browser.expectAccounts("admin (current) (locked)")

	browser.expect(http.StatusOK, browser.add("player"))
	if browser.who() != "player" {
		t.Fatal("the account added should be the one in use")
	}
	browser.expectAccounts("player (current)", "admin (locked)")
	// Both are still signed in: the admin's session waits, and wasn't ended as a plain sign-in ends the one before
	if api.sessions(t, "admin") != 1 || api.sessions(t, "player") != 2 {
		t.Fatal("each sign-in should have kept its session")
	}
	if browser.cookie("accounts") != adminToken {
		t.Fatal("the session set aside should be the one that was in use")
	}
	// While it waits it signs in to nothing, even for someone who copies it out of the browser
	if api.signsIn(t, adminToken) {
		t.Fatal("a session set aside still signs in")
	}
	if !api.signsIn(t, browser.cookie("token")) {
		t.Fatal("the session in use doesn't sign in")
	}
}

// Scripts can't read the other accounts' sessions, and they're sent only to the addresses that switch accounts
func TestTheOtherAccountsCookieIsKeptFromScripts(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	request, err := http.NewRequest(http.MethodPost, api.app.URL+"/api/v1/auth/login", strings.NewReader(
		url.Values{"add": {"true"}, "password": {"password-player"}, "username": {"player"}}.Encode()))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	answer, err := browser.client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	answer.Body.Close()
	found := map[string]bool{}
	for _, cookie := range answer.Cookies() {
		found[cookie.Name] = true
		if !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode {
			t.Fatalf("the %s cookie can be read by scripts or sent from other sites", cookie.Name)
		}
		if cookie.Name == "accounts" && cookie.Path != "/api/v1/auth" {
			t.Fatalf("the accounts cookie is sent to %q", cookie.Path)
		}
	}
	if !found["token"] || !found["accounts"] {
		t.Fatalf("cookies set: %v", found)
	}
	// The answer names the new session only, as a plain sign-in does
	library, err := url.Parse(api.app.URL + "/api/v1/preference")
	if err != nil {
		t.Fatal(err)
	}
	for _, cookie := range browser.client.Jar.Cookies(library) {
		if cookie.Name == "accounts" {
			t.Fatal("the other accounts' sessions are sent with every request")
		}
	}
}

func TestSwitchingAsksForALockedAccountsPassword(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	browser.expect(http.StatusOK, browser.add("player"))
	accounts := browser.expectAccounts("player (current)", "admin (locked)")
	admin, player := accounts[1].ID, accounts[0].ID
	playerToken := browser.cookie("token")

	// An admin's account is locked unless they say otherwise
	browser.expect(http.StatusUnauthorized, browser.switchTo(admin, ""))
	browser.expect(http.StatusUnauthorized, browser.switchTo(admin, "password-player"))
	if browser.who() != "player" {
		t.Fatal("a refused switch changed who is signed in")
	}
	browser.expect(http.StatusOK, browser.switchTo(admin, "password-admin"))
	if browser.who() != "admin" {
		t.Fatal("the switch didn't sign in to the admin")
	}
	browser.expectAccounts("admin (current) (locked)", "player")
	browser.expect(http.StatusOK, browser.get("/api/v1/users"))
	if api.signsIn(t, playerToken) {
		t.Fatal("the session switched away from still signs in")
	}

	// A player's isn't, so going back takes nothing
	browser.expect(http.StatusOK, browser.switchTo(player, ""))
	if browser.who() != "player" || browser.cookie("token") != playerToken {
		t.Fatal("the switch back should take up the player's session again")
	}
	browser.expect(http.StatusForbidden, browser.get("/api/v1/users"))
	// No session was made or lost on the way
	if api.sessions(t, "admin") != 1 || api.sessions(t, "player") != 2 {
		t.Fatal("switching should keep each account's session")
	}
}

func TestAnAccountChoosesItsLock(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	browser.expect(http.StatusOK, browser.add("player"))
	accounts := browser.expectAccounts("player (current)", "admin (locked)")
	admin, player := accounts[1].ID, accounts[0].ID

	browser.expect(http.StatusBadRequest, browser.form(http.MethodPut, "/api/v1/auth/switch_lock", url.Values{"locked": {"yes"}}))
	browser.expect(http.StatusOK, browser.form(http.MethodPut, "/api/v1/auth/switch_lock", url.Values{"locked": {"true"}}))
	browser.expectAccounts("player (current) (locked)", "admin (locked)")
	browser.expect(http.StatusOK, browser.switchTo(admin, "password-admin"))
	browser.expect(http.StatusUnauthorized, browser.switchTo(player, ""))
	browser.expect(http.StatusOK, browser.switchTo(player, "password-player"))

	// The admin may do without theirs. Only the account itself chooses: here the player's request changed the
	// player's lock, and this one, the admin's
	browser.expect(http.StatusOK, browser.switchTo(admin, "password-admin"))
	browser.expect(http.StatusOK, browser.form(http.MethodPut, "/api/v1/auth/switch_lock", url.Values{"locked": {"false"}}))
	browser.expectAccounts("admin (current)", "player (locked)")
	browser.expect(http.StatusOK, browser.switchTo(player, "password-player"))
	browser.expect(http.StatusOK, browser.switchTo(admin, ""))

	signedOut := api.browser(t)
	signedOut.expect(http.StatusUnauthorized, signedOut.form(http.MethodPut, "/api/v1/auth/switch_lock", url.Values{"locked": {"false"}}))
}

func TestWrongPasswordsOnSwitchingAreLimited(t *testing.T) {
	t.Setenv("SIGN_IN_ATTEMPTS", "3")
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	browser.expect(http.StatusOK, browser.add("player"))
	admin := browser.accounts()[1].ID
	for range 3 {
		browser.expect(http.StatusUnauthorized, browser.switchTo(admin, "wrong password"))
	}
	browser.expect(http.StatusTooManyRequests, browser.switchTo(admin, "password-admin"))
	if browser.who() != "player" {
		t.Fatal("a refused switch changed who is signed in")
	}
}

// A browser switches only to the accounts it holds a session for: knowing an account's id isn't enough
func TestSwitchingNeedsTheAccountsSessionOnTheBrowser(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")
	other := api.register(t, "other")
	other.expect(http.StatusOK, other.add("player"))

	player.expect(http.StatusNotFound, player.switchTo(admin.id, "password-admin"))
	player.expect(http.StatusNotFound, player.switchTo(other.id, ""))
	player.expect(http.StatusNotFound, player.switchTo(player.id, ""))
	player.expect(http.StatusNotFound, player.send(http.MethodDelete, "/api/v1/auth/accounts/"+other.id, "", nil))
	if player.who() != "player" {
		t.Fatal("a refused switch changed who is signed in")
	}
	signedOut := api.browser(t)
	signedOut.expect(http.StatusNotFound, signedOut.switchTo(admin.id, "password-admin"))
	signedOut.expect(http.StatusBadRequest, signedOut.form(http.MethodPost, "/api/v1/auth/switch", url.Values{}))
	if signedOut.who() != "" {
		t.Fatal("a refused switch signed a browser in")
	}
	// A cookie made up by hand holds no sessions
	forged, err := http.NewRequest(http.MethodGet, api.app.URL+"/api/v1/auth/accounts", nil)
	if err != nil {
		t.Fatal(err)
	}
	forged.AddCookie(&http.Cookie{Name: "accounts", Value: admin.id + ".not-a-token." + strings.Repeat("A", 43)})
	answer, err := http.DefaultClient.Do(forged)
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	cleared := false
	for _, cookie := range answer.Cookies() {
		cleared = cleared || (cookie.Name == "accounts" && cookie.MaxAge < 0)
	}
	if !cleared {
		t.Fatal("a cookie with no good sessions should be dropped")
	}
}

func TestADeviceKeepsSoManyAccounts(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	names := []string{"one", "two", "three", "four", "five"}
	for _, name := range names {
		api.register(t, name)
	}
	for _, name := range names[:auth.MaxDeviceAccounts-1] {
		browser.expect(http.StatusOK, browser.add(name))
	}
	browser.expectAccounts("four (current)", "three", "two", "one", "admin (locked)")

	// One more is refused before its password is looked at, and nothing is signed in for it
	before := api.sessions(t, "five")
	browser.expect(http.StatusConflict, browser.add("five"))
	browser.expect(http.StatusConflict, browser.form(http.MethodPost, "/api/v1/auth/login",
		url.Values{"add": {"true"}, "password": {"wrong password"}, "username": {"five"}}))
	if api.sessions(t, "five") != before || browser.who() != "four" {
		t.Fatal("a refused account was signed in")
	}

	// Signing in again to one that's there takes no new place, and replaces its session
	browser.expect(http.StatusOK, browser.form(http.MethodPost, "/api/v1/auth/login",
		url.Values{"add": {"true"}, "password": {"password-two"}, "username": {" TWO "}}))
	browser.expectAccounts("two (current)", "four", "three", "one", "admin (locked)")
	if api.sessions(t, "two") != 2 {
		t.Fatal("the session the browser kept for the account should have ended")
	}
	// With one signed out there's room again
	browser.expect(http.StatusOK, browser.send(http.MethodDelete, "/api/v1/auth/accounts/"+api.userID(t, "one"), "", nil))
	browser.expect(http.StatusOK, browser.add("five"))
	browser.expectAccounts("five (current)", "two", "four", "three", "admin (locked)")
}

func TestAddingTheAccountInUseOrWhileSignedOutIsAPlainSignIn(t *testing.T) {
	api := newAPI(t)
	api.register(t, "admin")
	browser := api.register(t, "player")
	browser.expect(http.StatusOK, browser.add("player"))
	browser.expectAccounts("player (current)")
	if api.sessions(t, "player") != 1 || browser.cookie("accounts") != "" {
		t.Fatal("signing in again to the account in use should replace its session")
	}

	signedOut := api.browser(t)
	signedOut.expect(http.StatusOK, signedOut.add("player"))
	signedOut.expectAccounts("player (current)")
	if signedOut.cookie("accounts") != "" {
		t.Fatal("there was no session to set aside")
	}
	signedOut.expect(http.StatusUnauthorized, signedOut.form(http.MethodPost, "/api/v1/auth/login",
		url.Values{"add": {"true"}, "password": {"wrong password"}, "username": {"admin"}}))
	if signedOut.who() != "player" || signedOut.cookie("accounts") != "" {
		t.Fatal("a sign-in that failed changed who is signed in")
	}
}

// A sign-in that doesn't ask to add an account replaces the one in use, as ever, and leaves the others be
func TestAPlainSignInReplacesOnlyTheAccountInUse(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	api.register(t, "other")
	browser.expect(http.StatusOK, browser.add("player"))
	browser.expect(http.StatusOK, browser.form(http.MethodPost, "/api/v1/auth/login",
		url.Values{"password": {"password-other"}, "username": {"other"}}))
	browser.expectAccounts("other (current)", "admin (locked)")
	if api.sessions(t, "player") != 1 || api.sessions(t, "admin") != 1 {
		t.Fatal("only the session in use should have ended")
	}
	// Signing in to one that waits takes it up with a new session
	browser.expect(http.StatusOK, browser.form(http.MethodPost, "/api/v1/auth/login",
		url.Values{"password": {"password-admin"}, "username": {"admin"}}))
	browser.expectAccounts("admin (current) (locked)")
	if api.sessions(t, "admin") != 1 || api.sessions(t, "other") != 1 || browser.cookie("accounts") != "" {
		t.Fatal("the sessions replaced should have ended")
	}
}

func TestLoggingOutLeavesTheOtherAccounts(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	api.register(t, "other")
	browser.expect(http.StatusOK, browser.add("player"))
	browser.expect(http.StatusOK, browser.add("other"))
	accounts := browser.expectAccounts("other (current)", "player", "admin (locked)")

	browser.expect(http.StatusFound, browser.get("/logout"))
	if browser.who() != "" {
		t.Fatal("logging out should leave the browser signed out, not in another account")
	}
	if api.sessions(t, "other") != 1 || api.sessions(t, "player") != 2 || api.sessions(t, "admin") != 1 {
		t.Fatal("only the session in use should have ended")
	}
	// The login page offers the ones left, each as it would be switched to
	browser.expectAccounts("player", "admin (locked)")
	browser.expect(http.StatusUnauthorized, browser.switchTo(accounts[2].ID, ""))
	browser.expect(http.StatusOK, browser.switchTo(accounts[1].ID, ""))
	browser.expectAccounts("player (current)", "admin (locked)")

	// Signed out of one that waits, by anyone at the browser
	browser.expect(http.StatusOK, browser.send(http.MethodDelete, "/api/v1/auth/accounts/"+accounts[2].ID, "", nil))
	browser.expect(http.StatusNotFound, browser.send(http.MethodDelete, "/api/v1/auth/accounts/"+accounts[2].ID, "", nil))
	browser.expect(http.StatusNotFound, browser.send(http.MethodDelete, "/api/v1/auth/accounts/"+accounts[1].ID, "", nil))
	browser.expectAccounts("player (current)")
	if api.sessions(t, "admin") != 0 {
		t.Fatal("the account signed out of kept its session")
	}
}

func TestLoggingOutOfEveryAccount(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	elsewhere := api.login(t, "admin")
	browser.expect(http.StatusOK, browser.add("player"))
	tokens := []string{browser.cookie("token"), browser.cookie("accounts")}

	browser.expect(http.StatusOK, browser.send(http.MethodDelete, "/api/v1/auth/accounts", "", nil))
	if browser.who() != "" || len(browser.accounts()) != 0 || browser.cookie("token") != "" || browser.cookie("accounts") != "" {
		t.Fatal("the browser should hold no account")
	}
	for _, token := range tokens {
		if api.signsIn(t, token) {
			t.Fatal("a session signed out of still signs in")
		}
	}
	// Other browsers are no business of this one's
	if elsewhere.who() != "admin" || api.sessions(t, "player") != 1 {
		t.Fatal("sessions on other browsers should go on")
	}
}

// A session that ended somewhere else is gone from the browser's list too, and can't be switched to
func TestSessionsEndedElsewhereAreDropped(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	api.register(t, "other")
	browser.expect(http.StatusOK, browser.add("player"))
	browser.expect(http.StatusOK, browser.add("other"))
	accounts := browser.expectAccounts("other (current)", "player", "admin (locked)")

	// The admin signs out everywhere else, from another browser
	elsewhere := api.login(t, "admin")
	elsewhere.expect(http.StatusOK, elsewhere.send(http.MethodDelete, "/api/v1/sessions/others", "", nil))
	browser.expect(http.StatusNotFound, browser.switchTo(accounts[2].ID, "password-admin"))
	browser.expectAccounts("other (current)", "player")
	if strings.Contains(browser.cookie("accounts"), ".") {
		t.Fatal("the ended session should have left the cookie")
	}

	// The player changes their password elsewhere, which ends their other sessions
	away := api.login(t, "player")
	away.expect(http.StatusOK, away.form(http.MethodPatch, "/api/v1/auth/password",
		url.Values{"new_password": {"another password"}, "password": {"password-player"}}))
	browser.expect(http.StatusNotFound, browser.switchTo(accounts[1].ID, ""))
	browser.expectAccounts("other (current)")
	if browser.cookie("accounts") != "" {
		t.Fatal("with no other account there's no cookie to keep")
	}
}

// A session that waits is still one of its account's devices, which the account can sign out
func TestAnAccountThatWaitsIsStillASignedInDevice(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	browser.expect(http.StatusOK, browser.add("player"))
	elsewhere := api.login(t, "admin")
	var devices []struct {
		Current bool `json:"current"`
	}
	elsewhere.expectJSON(http.StatusOK, &devices, elsewhere.get("/api/v1/sessions"))
	if len(devices) != 2 {
		t.Fatalf("%d devices, with one in use and one waiting", len(devices))
	}
}

func TestSwitchingFromAnotherSiteIsRefused(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	browser.expect(http.StatusOK, browser.add("player"))
	admin := browser.accounts()[1].ID
	for _, attempt := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/v1/auth/switch", url.Values{"password": {"password-admin"}, "userId": {admin}}.Encode()},
		{http.MethodDelete, "/api/v1/auth/accounts", ""},
		{http.MethodDelete, "/api/v1/auth/accounts/" + admin, ""},
		{http.MethodPut, "/api/v1/auth/switch_lock", url.Values{"locked": {"false"}}.Encode()},
	} {
		request, err := http.NewRequest(attempt.method, api.app.URL+attempt.path, strings.NewReader(attempt.body))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		request.Header.Set("Sec-Fetch-Site", "cross-site")
		answer, err := browser.client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		answer.Body.Close()
		if answer.StatusCode != http.StatusForbidden {
			t.Fatalf("%s %s from another site answered %d", attempt.method, attempt.path, answer.StatusCode)
		}
	}
	browser.expectAccounts("player (current)", "admin (locked)")
}

// A request signed in by a header has no cookie session to set aside: it signs in, and nothing waits
func TestAddingWithATokenInAHeaderSetsNothingAside(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	api.register(t, "player")
	request, err := http.NewRequest(http.MethodPost, api.app.URL+"/api/v1/auth/login", strings.NewReader(
		url.Values{"add": {"true"}, "password": {"password-player"}, "username": {"player"}}.Encode()))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request.Header.Set("Authorization", "Bearer "+admin.cookie("token"))
	answer, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	answer.Body.Close()
	for _, cookie := range answer.Cookies() {
		if cookie.Name == "accounts" {
			t.Fatal("a session carried in a header was set aside in a cookie")
		}
	}
	if answer.StatusCode != http.StatusOK {
		t.Fatalf("answered %d", answer.StatusCode)
	}
}

// A page still open from before the browser switched says which account it was loaded for, and is refused: its saves
// don't land in the account switched to
func TestAPageLoadedForAnotherAccountIsRefused(t *testing.T) {
	api := newAPI(t)
	browser := api.register(t, "admin")
	api.register(t, "player")
	admin := browser.id
	browser.expect(http.StatusOK, browser.add("player"))
	player := browser.accounts()[0].ID
	for _, test := range []struct {
		account string
		status  int
	}{{admin, http.StatusConflict}, {player, http.StatusOK}, {"", http.StatusOK}} {
		request, err := http.NewRequest(http.MethodPost, api.app.URL+"/api/v1/preference", strings.NewReader("{}"))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Content-Type", "application/json")
		if test.account != "" {
			request.Header.Set("X-Account", test.account)
		}
		answer, err := browser.client.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		answer.Body.Close()
		if answer.StatusCode != test.status {
			t.Fatalf("as %q: answered %d, not %d", test.account, answer.StatusCode, test.status)
		}
	}
}
