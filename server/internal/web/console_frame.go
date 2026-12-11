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
// is looked up, and on a console's origin no session cookie is sent anyway. It's answered on those origins only: the
// page runs whatever script the page that frames it names, which on the app's own address would run signed in. The
// dev server answers it from this file too
//
//go:embed console_frame.html
var consoleFrameHTML []byte

// consoleFrame answers the console's page. Origin-Agent-Cluster asks the browser for an agent cluster, and so a process,
// of its own for each console's origin, though they're all one site. A browser that gives a site one process whatever
// its origins (Firefox) runs every console in the page's own, which is why each console's emulator runs on a thread of
// its own where it can (see src/emulator/linked-ds/kinds.ts)
func (s *Server) consoleFrame(w http.ResponseWriter, r *http.Request) {
	if !s.isConsoleOrigin(publicOrigin(r)) {
		http.NotFound(w, r)
		return
	}
	header := w.Header()
	header.Set("Cache-Control", "no-cache")
	header.Set("Content-Type", "text/html; charset=UTF-8")
	header.Set("Origin-Agent-Cluster", "?1")
	// Shown by a game's page that's cross-origin isolated, the console is isolated too, and its emulator can run on a
	// thread of its own: the page may only show a frame that says it's isolated, and that lets other origins show it
	header.Set("Cross-Origin-Embedder-Policy", "require-corp")
	header.Set("Cross-Origin-Resource-Policy", "cross-origin")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Content-Security-Policy", "frame-ancestors "+consoleFrameAncestors(s.config.ConsoleFrameAncestors,
		publicOrigin(r)))
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		w.Write(consoleFrameHTML)
	}
}

// isConsoleOrigin is whether origin is one of CONSOLE_ORIGINS, by its host: a proxy that doesn't say the request came
// by https would otherwise have every console's page refused
func (s *Server) isConsoleOrigin(origin string) bool {
	for _, console := range s.config.ConsoleOrigins {
		if hostOf(console) != "" && hostOf(console) == hostOf(origin) {
			return true
		}
	}
	return false
}

// hostOf is an origin's host, in lower case and without the port its scheme would use anyway
func hostOf(origin string) string {
	parsed, err := url.Parse(origin)
	if err != nil {
		return ""
	}
	return strings.ToLower(withoutDefaultPort(parsed.Scheme, parsed.Host))
}

// consoleFrameAncestors is CONSOLE_FRAME_ANCESTORS when it's set, and otherwise the site the console's origin is a
// subdomain of and that site's other subdomains, by the same scheme and port: https://ds1.games.example may be shown by
// https://games.example and https://*.games.example. An origin that's no subdomain (an address, a single name), or
// whose parent is a whole top-level domain such as "com", which would let any site at all show it, may only be shown
// by itself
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
	if !ok || parent == "" || net.ParseIP(hostname) != nil || (!strings.Contains(parent, ".") && parent != "localhost") {
		return "'self'"
	}
	port := ""
	if parsed.Port() != "" {
		port = ":" + parsed.Port()
	}
	return parsed.Scheme + "://" + parent + port + " " + parsed.Scheme + "://*." + parent + port
}
