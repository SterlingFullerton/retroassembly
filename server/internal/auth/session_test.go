package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// The session token is a Bearer header's, or the cookie's. A header of another kind, as a proxy in front adds for its
// own sign-in, is not one: taken for a token, it would sign out everyone who came through that proxy
func TestToken(t *testing.T) {
	for _, test := range []struct{ header, cookie, want string }{
		{"", "", ""},
		{"", "fromcookie", "fromcookie"},
		{"Bearer fromheader", "fromcookie", "fromheader"},
		{"Basic dXNlcjpwYXNz", "fromcookie", "fromcookie"},
		{"Basic dXNlcjpwYXNz", "", ""},
		{"Bearer ", "fromcookie", "fromcookie"},
	} {
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		if test.header != "" {
			request.Header.Set("Authorization", test.header)
		}
		if test.cookie != "" {
			request.AddCookie(&http.Cookie{Name: "token", Value: test.cookie})
		}
		if got := Token(request); got != test.want {
			t.Errorf("header %q, cookie %q: %q, want %q", test.header, test.cookie, got, test.want)
		}
	}
}
