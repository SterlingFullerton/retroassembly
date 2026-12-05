package web

import (
	_ "embed"
	"net"
	"net/http"
	"net/url"
	"strings"
)

// The page a linked DS console runs in, in a frame of the game's page on one of CONSOLE_ORIGINS (see
// src/emulator/linked-ds/). It needs no user: the game's page sends it everything, so it's answered before the session
// is looked up, and on a console's origin no session cookie is sent anyway. The dev server answers it from this file too
//
//go:embed console_frame.html
var consoleFrameHTML []byte

// consoleFrame answers the console's page. Origin-Agent-Cluster asks the browser for an agent cluster, and so a process,
// of its own for each console's origin, though they're all one site
func (s *Server) consoleFrame(w http.ResponseWriter, r *http.Request) {
	header := w.Header()
	header.Set("Cache-Control", "no-cache")
	header.Set("Content-Type", "text/html; charset=UTF-8")
	header.Set("Origin-Agent-Cluster", "?1")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Content-Security-Policy", "frame-ancestors "+consoleFrameAncestors(s.config.ConsoleFrameAncestors,
		publicOrigin(r)))
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		w.Write(consoleFrameHTML)
	}
}

// consoleFrameAncestors is CONSOLE_FRAME_ANCESTORS when it's set, and otherwise the site the console's origin is a
// subdomain of and that site's other subdomains, by the same scheme and port: https://ds1.games.example may be shown by
// https://games.example and https://*.games.example. An origin that's no subdomain (an address, a single name) may only
// be shown by itself
func consoleFrameAncestors(setting, origin string) string {
	if setting != "" {
		return setting
	}
	parsed, err := url.Parse(origin)
	if err != nil {
		return "'self'"
	}
	hostname := parsed.Hostname()
	parent, ok := strings.CutPrefix(hostname, strings.SplitN(hostname, ".", 2)[0]+".")
	if !ok || parent == "" || net.ParseIP(hostname) != nil {
		return "'self'"
	}
	port := ""
	if parsed.Port() != "" {
		port = ":" + parsed.Port()
	}
	return parsed.Scheme + "://" + parent + port + " " + parsed.Scheme + "://*." + parent + port
}
