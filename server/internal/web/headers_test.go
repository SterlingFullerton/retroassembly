package web

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Without Sec-Fetch-Site, as from an older browser, a request is from another site when its Origin is another host
func TestFromAnotherSite(t *testing.T) {
	for _, test := range []struct {
		name                       string
		fetchSite, origin, forward string
		want                       bool
	}{
		{name: "Sec-Fetch-Site same-origin", fetchSite: "same-origin", origin: "https://evil.example"},
		{name: "Sec-Fetch-Site cross-site", fetchSite: "cross-site", want: true},
		{name: "Sec-Fetch-Site same-site", fetchSite: "same-site", want: true},
		{name: "neither, as from curl"},
		{name: "Origin of this host", origin: "http://games.example"},
		{name: "Origin of this host, other case", origin: "http://GAMES.example"},
		{name: "Origin of another host", origin: "https://evil.example", want: true},
		{name: "Origin of a sibling subdomain", origin: "http://other.games.example", want: true},
		{name: "null Origin", origin: "null", want: true},
		{name: "Origin of the proxy's host", origin: "https://public.example", forward: "public.example"},
	} {
		request := httptest.NewRequest(http.MethodPost, "http://games.example/api/v1/favorites", nil)
		if test.fetchSite != "" {
			request.Header.Set("Sec-Fetch-Site", test.fetchSite)
		}
		if test.origin != "" {
			request.Header.Set("Origin", test.origin)
		}
		if test.forward != "" {
			request.Header.Set("X-Forwarded-Host", test.forward)
		}
		if got := fromAnotherSite(request); got != test.want {
			t.Errorf("%s: %v", test.name, got)
		}
	}
}

// The app's pages may be framed only where FRAME_ANCESTORS says, the app itself by default
func TestFrameAncestors(t *testing.T) {
	root := t.TempDir()
	html := `<script type="module" src="/assets/manifest-abc123.js"></script>`
	if err := os.WriteFile(filepath.Join(root, "index.html"), []byte(html), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ setting, csp, frameOptions string }{
		{"'self'", "frame-ancestors 'self'", "SAMEORIGIN"},
		{"'self' https://dashboard.example", "frame-ancestors 'self' https://dashboard.example", ""},
		{"", "", ""},
	} {
		page, _, err := loadPage(root)
		if err != nil {
			t.Fatal(err)
		}
		page.frameAncestors = test.setting
		recorder := httptest.NewRecorder()
		page.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/library", nil))
		header := recorder.Header()
		if header.Get("Content-Security-Policy") != test.csp || header.Get("X-Frame-Options") != test.frameOptions {
			t.Errorf("%q: %q, %q", test.setting, header.Get("Content-Security-Policy"), header.Get("X-Frame-Options"))
		}
	}
}

// A linked console's page asks for a process of its own, and may be shown only by the site its origin is a subdomain of
func TestConsoleFrame(t *testing.T) {
	for _, test := range []struct{ setting, origin, address, forwardedProto, csp string }{
		{"", "https://ds1.games.example", "http://ds1.games.example/console-frame", "https",
			"frame-ancestors https://games.example https://*.games.example"},
		{"", "http://c1.localhost:8010", "http://c1.localhost:8010/console-frame", "",
			"frame-ancestors http://localhost:8010 http://*.localhost:8010"},
		{"", "http://192.168.2.16:8000", "http://192.168.2.16:8000/console-frame", "", "frame-ancestors 'self'"},
		{"", "http://localhost:8000", "http://localhost:8000/console-frame", "", "frame-ancestors 'self'"},
		// A whole top-level domain is no site to share with
		{"", "http://ds1.com", "http://ds1.com/console-frame", "", "frame-ancestors 'self'"},
		{"https://play.example", "http://ds1.games.example", "http://ds1.games.example/console-frame", "",
			"frame-ancestors https://play.example"},
	} {
		s := &Server{}
		s.config.ConsoleFrameAncestors = test.setting
		s.config.ConsoleOrigins = []string{"https://other.example", test.origin}
		request := httptest.NewRequest(http.MethodGet, test.address, nil)
		if test.forwardedProto != "" {
			request.Header.Set("X-Forwarded-Proto", test.forwardedProto)
		}
		recorder := httptest.NewRecorder()
		s.consoleFrame(recorder, request)
		header := recorder.Header()
		if header.Get("Origin-Agent-Cluster") != "?1" || header.Get("Content-Security-Policy") != test.csp {
			t.Errorf("%s: %q, %q", test.address, header.Get("Origin-Agent-Cluster"), header.Get("Content-Security-Policy"))
		}
		// So a page that's cross-origin isolated may show it, and it's isolated too: its emulator's thread needs that
		if header.Get("Cross-Origin-Embedder-Policy") != "require-corp" || header.Get("Cross-Origin-Resource-Policy") != "cross-origin" {
			t.Errorf("%s: %q, %q", test.address, header.Get("Cross-Origin-Embedder-Policy"), header.Get("Cross-Origin-Resource-Policy"))
		}
		if !strings.Contains(recorder.Body.String(), "console-frame:ready") {
			t.Errorf("%s: not the console's page", test.address)
		}
	}
	// Anywhere but a console's origin, the app's own address included, there's no such page
	for _, address := range []string{"http://games.example/console-frame", "http://ds2.games.example/console-frame"} {
		s := &Server{}
		s.config.ConsoleOrigins = []string{"https://ds1.games.example"}
		request := httptest.NewRequest(http.MethodGet, address, nil)
		request.Header.Set("X-Forwarded-Proto", "https")
		recorder := httptest.NewRecorder()
		s.consoleFrame(recorder, request)
		if recorder.Code != http.StatusNotFound || strings.Contains(recorder.Body.String(), "console-frame:ready") {
			t.Errorf("%s: answered %d", address, recorder.Code)
		}
	}
}

// The Dolphin web player's files are isolated, for its threads, and its page may only be shown by the app's own pages
func TestDolphinPlayerHeaders(t *testing.T) {
	s := &Server{threadedConsoles: map[string]bool{}, linkedThreadedConsoles: map[string]bool{}}
	handler := s.isolation(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	for _, test := range []struct {
		path, csp string
		player    bool
	}{
		{"/dolphin/2cb4d320dfa9b20a/index.html", "frame-ancestors 'self'", true},
		{"/dolphin/2cb4d320dfa9b20a/dolphin-emu-nogui.wasm", "", true},
		{"/dolphin/index.html", "", false},
		{"/assets/dolphin/2cb4d320dfa9b20a/index.html", "", false},
	} {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, test.path, nil))
		header := recorder.Header()
		player := header.Get("Cross-Origin-Opener-Policy") == "same-origin" &&
			header.Get("Cross-Origin-Embedder-Policy") == "require-corp" &&
			header.Get("Cross-Origin-Resource-Policy") == "same-origin"
		if player != test.player || header.Get("Content-Security-Policy") != test.csp {
			t.Errorf("%s: isolated %v, CSP %q", test.path, player, header.Get("Content-Security-Policy"))
		}
	}
}

// A threaded console's pages are isolated always; the pages of one whose linked games use threads, only while linked
// games are offered
func TestIsolation(t *testing.T) {
	tests := []struct {
		linked   bool
		path     string
		isolated bool
	}{
		{false, "/library/platform/psp/rom/Game.iso", true},
		{false, "/library/settings/consoles/psp", true},
		{false, "/library/platform/nds/rom/Game.nds", false},
		{true, "/library/platform/nds/rom/Game.nds", true},
		{true, "/library/platform/nds", true},
		{true, "/library/platform/gba/rom/Game.gba", false},
		{true, "/library", false},
	}
	for _, test := range tests {
		s := &Server{threadedConsoles: map[string]bool{"psp": true}, linkedThreadedConsoles: map[string]bool{}}
		if test.linked {
			s.linkedThreadedConsoles["nds"] = true
		}
		recorder := httptest.NewRecorder()
		handler := s.isolation(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, test.path, nil))
		header := recorder.Header()
		isolated := header.Get("Cross-Origin-Opener-Policy") == "same-origin" && header.Get("Cross-Origin-Embedder-Policy") == "require-corp"
		if isolated != test.isolated {
			t.Errorf("%s, linked games %v: isolated %v", test.path, test.linked, isolated)
		}
	}
}
