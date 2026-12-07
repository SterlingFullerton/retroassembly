package auth

import (
	"regexp"
	"testing"

	"retroassembly/server/internal/shared"
)

// The browser checks a new account's name and password by the rules in src/constants/auth.ts, which reach the server
// through shared.json: these hold the server's own rules to them, so the two can't drift apart
func TestRulesMatchTheBrowser(t *testing.T) {
	data, err := shared.Load()
	if err != nil {
		t.Fatal(err)
	}
	if data.Auth.MinPasswordLength != MinPasswordLength {
		t.Errorf("the browser asks for passwords of %d, the server %d", data.Auth.MinPasswordLength, MinPasswordLength)
	}
	rule := data.Auth.Username
	// An input's pattern must match the whole value, as anchoring it does here
	pattern := regexp.MustCompile(`^(?:` + rule.Pattern + `)$`)
	for _, name := range []string{
		"", "a", "ab", "johnsmith", "John.Smith-2_x", "a b", "name!", "jöhn", "jоhn", "名前", "a/b",
		"abcdefghijklmnopqrstuvwxyz012345", "abcdefghijklmnopqrstuvwxyz0123456",
	} {
		browser := len(name) >= rule.MinLength && len(name) <= rule.MaxLength && pattern.MatchString(name)
		if server := ValidUsername(name); browser != server {
			t.Errorf("%q: the browser says %v, the server %v", name, browser, server)
		}
	}
}
