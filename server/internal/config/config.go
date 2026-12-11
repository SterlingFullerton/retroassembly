// Package config reads the settings (ROMS_DIR, CDN_CACHE and the rest; see Names), as src/constants/env.ts does.
package config

import (
	"errors"
	"log"
	"math"
	"net/netip"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"retroassembly/server/internal/jsnum"
)

// Directories are where each kind of stored file is kept. A kind with no folder of its own set is kept where it always
// was: in the storage folder, or the cache in the data folder
type Directories struct {
	Artwork     string
	Attachments string
	Bioses      string
	Cache       string
	Data        string
	GameSaves   string
	// A folder of games and BIOS files already on the server, added to the library where they are and never written to
	// (LIBRARY_DIR): none when it isn't set
	Library string
	Roms    string
	States  string
	Storage string
}

// NASGames is where the game service on the NAS is, and the key it expects
type NASGames struct {
	Key string
	URL string
}

// TURN is the relay play together's browsers fall back on when they can't reach each other directly: where it is,
// as WebRTC writes it (TURN_URLS, comma-separated, such as turn:100.64.0.1:3478), and the secret it shares with this
// server for the short-lived logins it hands out (TURN_SECRET). There's no relay while either is unset
type TURN struct {
	Secret string
	URLs   []string
}

// DirectorySettings are the settings that give a kind of file a folder of its own
var DirectorySettings = map[string]string{
	"ARTWORK_DIR": "artwork",
	"BIOSES_DIR":  "bioses",
	"CACHE_DIR":   "cache",
	"SAVES_DIR":   "game saves",
	"ROMS_DIR":    "roms",
	"STATES_DIR":  "states",
}

// Names are the settings, each with the longer name it had before, which is still read when the short one isn't set
var Names = map[string]string{
	"ARTWORK_DIR":                 "RETROASSEMBLY_RUN_TIME_ARTWORK_DIRECTORY",
	"BIOSES_DIR":                  "RETROASSEMBLY_RUN_TIME_BIOSES_DIRECTORY",
	"CACHE_DIR":                   "RETROASSEMBLY_RUN_TIME_CACHE_DIRECTORY",
	"CDN_CACHE":                   "RETROASSEMBLY_RUN_TIME_CDN_CACHE",
	"CDN_OFFLINE":                 "RETROASSEMBLY_RUN_TIME_CDN_OFFLINE",
	"CDN_PREFETCH":                "RETROASSEMBLY_RUN_TIME_CDN_PREFETCH",
	"CLIENT_DIR":                  "RETROASSEMBLY_GO_CLIENT_ROOT",
	"DATA_DIR":                    "RETROASSEMBLY_RUN_TIME_DATA_DIRECTORY",
	"GAME_INFO_DB":                "RETROASSEMBLY_RUN_TIME_GAME_INFO_DATABASE",
	"MAX_AUTO_STATES":             "RETROASSEMBLY_RUN_TIME_MAX_AUTO_STATES_PER_ROM",
	"MAX_ROMS":                    "RETROASSEMBLY_RUN_TIME_MAX_ROM_COUNT",
	"MAX_UPLOAD":                  "RETROASSEMBLY_RUN_TIME_MAX_UPLOAD_AT_ONCE",
	"MIGRATIONS_DIR":              "RETROASSEMBLY_GO_MIGRATIONS_DIRECTORY",
	"OIDC_CLIENT_ID":              "RETROASSEMBLY_RUN_TIME_OIDC_CLIENT_ID",
	"OIDC_CLIENT_SECRET":          "RETROASSEMBLY_RUN_TIME_OIDC_CLIENT_SECRET",
	"OIDC_ISSUER":                 "RETROASSEMBLY_RUN_TIME_OIDC_ISSUER",
	"OIDC_LINK_PASSWORD_ACCOUNTS": "RETROASSEMBLY_RUN_TIME_OIDC_LINK_PASSWORD_ACCOUNTS",
	"OIDC_REDIRECT_URI":           "RETROASSEMBLY_RUN_TIME_OIDC_REDIRECT_URI",
	"OIDC_REQUIRED_ROLE":          "RETROASSEMBLY_RUN_TIME_OIDC_REQUIRED_ROLE",
	"OIDC_SCOPES":                 "RETROASSEMBLY_RUN_TIME_OIDC_SCOPES",
	"OIDC_SESSION_MAX_AGE":        "RETROASSEMBLY_RUN_TIME_OIDC_SESSION_MAX_AGE",
	"PORT":                        "RETROASSEMBLY_RUN_TIME_PORT",
	"ROMS_DIR":                    "RETROASSEMBLY_RUN_TIME_ROMS_DIRECTORY",
	"SAVES_DIR":                   "RETROASSEMBLY_RUN_TIME_GAME_SAVES_DIRECTORY",
	"STATES_DIR":                  "RETROASSEMBLY_RUN_TIME_STATES_DIRECTORY",
	"STORAGE_DIR":                 "RETROASSEMBLY_RUN_TIME_STORAGE_DIRECTORY",
	"STORAGE_HOST":                "RETROASSEMBLY_RUN_TIME_STORAGE_HOST",
}

// Get is a setting by its name, or by its old name when the new one is unset or empty
func Get(name string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return os.Getenv(Names[name])
}

// Lookup is a setting by its name, or by its old name, and whether either is set at all, even to nothing
func Lookup(name string) (string, bool) {
	if value, set := os.LookupEnv(name); set {
		return value, true
	}
	if old, known := Names[name]; known {
		return os.LookupEnv(old)
	}
	return "", false
}

type OIDC struct {
	ClientID     string
	ClientSecret string
	// A file of certificate authorities trusted for the provider besides the system's (NODE_EXTRA_CA_CERTS, which the
	// Node server trusts them from)
	ExtraCertificates string
	Issuer            string
	// Whether an identity may be linked to an account with a password that has its username
	LinkPasswordAccounts bool
	// Where the provider sends the browser back to. Unset, it's /login/oidc/callback on the address the app was reached at
	RedirectURI string
	// A role the identity must have to sign in, from its roles claim. Unset, any identity may
	RequiredRole string
	Scopes       string
	// How long a session started with OIDC lasts
	SessionMaxAge time.Duration
}

// sessionMaxAge reads milliseconds as the Node server does, Math.trunc(Number(value)), with 8 hours for anything that
// isn't above zero
func sessionMaxAge(value string) time.Duration {
	parsed := jsnum.Number(value)
	if math.IsNaN(parsed) || math.Trunc(parsed) <= 0 {
		return 8 * time.Hour
	}
	if math.IsInf(parsed, 1) || parsed > float64(math.MaxInt64/int64(time.Millisecond)) {
		return time.Duration(math.MaxInt64)
	}
	return time.Duration(math.Trunc(parsed)) * time.Millisecond
}

type Config struct {
	// Whether the server keeps its own copies of CDN files (CDN_CACHE)
	CDNCache bool
	// With the cache on, pages get only what's already in it (CDN_OFFLINE)
	CDNOffline bool
	// What the cache downloads when the server starts (CDN_PREFETCH)
	CDNPrefetch string
	// How many days a file found missing upstream is remembered before it's looked for again, 0 for forever
	// (CDN_RECHECK_DAYS, 30 by default)
	CDNRecheckDays float64
	// Whether downloaded images are kept as they came beside their WebP copy (CDN_KEEP_ORIGINALS, true unless "false")
	CDNKeepOriginals bool
	// The built browser app, dist/client
	ClientRoot  string
	Directories Directories
	// How many automatic save states are kept for each game (MAX_AUTO_STATES, 20 unless a whole number from 1)
	MaxAutoStatesPerRom int
	// How many games a library may hold (MAX_ROMS), 0 for no limit, which is also what anything but a whole number
	// from 1 means
	MaxRomCount int
	// How many files one upload may pick (MAX_UPLOAD, 1000 unless a whole number from 1); the browser keeps to it
	MaxUploadAtOnce int
	// The SQL migrations Drizzle writes, src/databases/migrations
	MigrationsDirectory string
	OIDC                OIDC
	// The game service on the NAS, which runs games for players whose own device can't: its address (NAS_GAMES_URL)
	// and the key it expects (NAS_GAMES_KEY). Games on the NAS are off while either is unset
	NASGames NASGames
	// Whether anyone can create an account from the login page, not only the first (OPEN_SIGNUP)
	OpenSignup bool
	Port       int
	// The most bytes of saves one file of a backup of all a player's saves holds: a larger backup is downloaded in
	// parts, 0 for one file however large (SAVES_BACKUP_PART_GB, in GiB, 1 by default)
	SavesBackupPart int64
	// How many bytes of save states and game saves a player or contributor may keep, 0 for no limit (SAVES_QUOTA_GB, in
	// GiB, 10 by default). Admins have none
	SavesQuota int64
	// Wrong passwords allowed for one username from one address in 15 minutes, 0 for no limit (SIGN_IN_ATTEMPTS, 10 by
	// default)
	SignInAttempts int
	// When set, stored files are sent from there instead of from disk
	StorageHost string
	// The sites that may show the app in a frame, as Content-Security-Policy's frame-ancestors lists them
	// (FRAME_ANCESTORS, 'self' by default)
	FrameAncestors string
	// The origins linked DS consoles run on, one for each console after the host's own (CONSOLE_ORIGINS, none by
	// default, which leaves linked play off). Each console is a frame on its own origin, so the browser gives it a
	// process of its own; each origin is another name for this server
	ConsoleOrigins []string
	// The sites that may show a console's frame, as frame-ancestors lists them (CONSOLE_FRAME_ANCESTORS). Unset, the
	// site a console's origin is a subdomain of and that site's other subdomains: ds1.games.example's frame may be shown
	// by games.example
	ConsoleFrameAncestors string
	// The reverse proxies in front of the app, by address or range (TRUSTED_PROXIES, none by default). Only a request
	// from one of them is taken to come from the address its X-Forwarded-For names; from anywhere else, that header is
	// whatever the sender wrote, and the connection's own address is used
	TrustedProxies []netip.Prefix
	TURN           TURN
}

// trustedProxies reads TRUSTED_PROXIES: addresses and ranges (192.168.2.16, 172.16.0.0/12), separated by commas or
// spaces. One that can't be read is left out, and said so
func trustedProxies(value string) []netip.Prefix {
	var proxies []netip.Prefix
	for _, entry := range strings.FieldsFunc(value, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' }) {
		prefix, err := netip.ParsePrefix(entry)
		if err != nil {
			address, addressErr := netip.ParseAddr(entry)
			if addressErr != nil {
				log.Printf("TRUSTED_PROXIES: %q is neither an address nor a range, and is left out", entry)
				continue
			}
			prefix = netip.PrefixFrom(address.Unmap(), address.Unmap().BitLen())
		}
		if prefix.Addr().Is4In6() {
			prefix = netip.PrefixFrom(prefix.Addr().Unmap(), prefix.Bits()-96)
		}
		proxies = append(proxies, prefix.Masked())
	}
	return proxies
}

// savesBackupPart reads SAVES_BACKUP_PART_GB, in GiB: 1 when unset or unreadable, and 0 (never split) only when set to 0
func savesBackupPart(value string) int64 {
	gigabytes := jsnum.Number(value)
	if strings.TrimSpace(value) == "" || math.IsNaN(gigabytes) || math.IsInf(gigabytes, 0) || gigabytes < 0 {
		gigabytes = 1
	}
	return int64(gigabytes * (1 << 30))
}

// savesQuota reads SAVES_QUOTA_GB, in GiB: 10 when unset or unreadable, and 0 (no limit) only when set to 0
func savesQuota(value string) int64 {
	gigabytes := jsnum.Number(value)
	if strings.TrimSpace(value) == "" || math.IsNaN(gigabytes) || math.IsInf(gigabytes, 0) || gigabytes < 0 {
		gigabytes = 10
	}
	return int64(gigabytes * (1 << 30))
}

// signInAttempts reads SIGN_IN_ATTEMPTS: 10 when unset or unreadable, and 0 (no limit) only when set to 0
func signInAttempts(value string) int {
	if strings.TrimSpace(value) == "" {
		return 10
	}
	if attempts, ok := jsnum.Whole(value); ok && attempts >= 0 {
		return attempts
	}
	return 10
}

func env(name, fallback string) string {
	if value := Get(name); value != "" {
		return value
	}
	return fallback
}

// setOr is the setting, even when it's set to nothing, or fallback when it isn't set at all, as es-toolkit's defaults
// fills in the Node server's
func setOr(name, fallback string) string {
	if value, set := Lookup(name); set {
		return value
	}
	return fallback
}

// positiveInteger reads a number as the Node server does, Math.trunc(Number(value)) || fallback: its whole part, or
// fallback for nothing, zero or anything that isn't a number. Below 1, where the Node server would misbehave, is the
// fallback too
func positiveInteger(value string, fallback int) int {
	parsed, ok := jsnum.Whole(value)
	if !ok || parsed < 1 {
		return fallback
	}
	return parsed
}

// recheckDays reads CDN_RECHECK_DAYS: a number of days, 0 for never; 30 when it's unset or isn't a number of days
func recheckDays(value string) float64 {
	parsed := jsnum.Number(value)
	if strings.TrimSpace(value) == "" || math.IsNaN(parsed) || math.IsInf(parsed, 0) || parsed < 0 {
		return 30
	}
	return parsed
}

func absolute(parts ...string) string {
	result, err := filepath.Abs(filepath.Join(parts...))
	if err != nil {
		return filepath.Join(parts...)
	}
	return result
}

// LibraryOverlap is the setting of the app's own folder that the games folder on the server (LIBRARY_DIR) is, is in, or
// holds, with that folder, or none. Scanning such a folder would add the app's own files, such as its uploads under
// their digests, as games again. The data folder only counts when the games folder holds it: one of its own inside the
// data folder, beside the database, holds none of the app's files
func (d Directories) LibraryOverlap() (setting, folder string) {
	if d.Library == "" {
		return "", ""
	}
	library := realPath(d.Library)
	if within(realPath(d.Data), library) {
		return "DATA_DIR", d.Data
	}
	for _, each := range []struct{ setting, folder string }{
		{"ROMS_DIR", d.Roms}, {"STORAGE_DIR", d.Storage}, {"BIOSES_DIR", d.Bioses},
		{"SAVES_DIR", d.GameSaves}, {"STATES_DIR", d.States}, {"ARTWORK_DIR", d.Artwork}, {"CACHE_DIR", d.Cache},
		{"ATTACHMENTS_DIR", d.Attachments},
	} {
		if each.folder == "" {
			continue
		}
		own := realPath(each.folder)
		if within(library, own) || within(own, library) {
			return each.setting, each.folder
		}
	}
	return "", ""
}

// realPath is a folder's absolute path with its links followed, as far as it's there
func realPath(folder string) string {
	folder = absolute(folder)
	if resolved, err := filepath.EvalSymlinks(folder); err == nil {
		return resolved
	}
	return folder
}

// within tells whether a path is a folder or in it
func within(filePath, folder string) bool {
	relative, err := filepath.Rel(folder, filePath)
	return err == nil && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)) &&
		!filepath.IsAbs(relative)
}

// libraryDirectory is LIBRARY_DIR as an absolute path, or none when it isn't set
func libraryDirectory(value string) string {
	if strings.TrimSpace(value) == "" {
		return ""
	}
	return absolute(value)
}

// Load reads the settings. Paths that aren't set are resolved against the current folder, as Node's path.resolve does
func Load() Config {
	dataDirectory := env("DATA_DIR", absolute("data"))
	// Not inside the data folder when only that is set: Node resolves the two separately
	storageDirectory := env("STORAGE_DIR", absolute("data", "storage"))
	artwork := Get("ARTWORK_DIR")
	attachments := filepath.Join(storageDirectory, "attachments")
	if artwork != "" {
		attachments = filepath.Join(artwork, "attachments")
	}

	port := 8000
	if parsed, _ := jsnum.Whole(Get("PORT")); parsed != 0 {
		port = parsed
	}

	return Config{
		CDNCache:         Get("CDN_CACHE") == "true",
		CDNOffline:       Get("CDN_OFFLINE") == "true",
		CDNPrefetch:      Get("CDN_PREFETCH"),
		CDNRecheckDays:   recheckDays(Get("CDN_RECHECK_DAYS")),
		CDNKeepOriginals: Get("CDN_KEEP_ORIGINALS") != "false",
		ClientRoot:       env("CLIENT_DIR", absolute("dist", "client")),
		Directories: Directories{
			Artwork:     artwork,
			Attachments: attachments,
			Bioses:      env("BIOSES_DIR", filepath.Join(storageDirectory, "bioses")),
			Cache:       env("CACHE_DIR", filepath.Join(dataDirectory, "cache")),
			Data:        dataDirectory,
			GameSaves:   env("SAVES_DIR", filepath.Join(storageDirectory, "game-saves")),
			Library:     libraryDirectory(Get("LIBRARY_DIR")),
			Roms:        env("ROMS_DIR", filepath.Join(storageDirectory, "roms")),
			States:      env("STATES_DIR", filepath.Join(storageDirectory, "states")),
			Storage:     storageDirectory,
		},
		MaxAutoStatesPerRom: positiveInteger(Get("MAX_AUTO_STATES"), 20),
		MaxRomCount:         positiveInteger(Get("MAX_ROMS"), 0),
		MaxUploadAtOnce:     positiveInteger(Get("MAX_UPLOAD"), 1000),
		MigrationsDirectory: env("MIGRATIONS_DIR", absolute("src", "databases", "migrations")),
		OIDC: OIDC{
			ClientID:             Get("OIDC_CLIENT_ID"),
			ClientSecret:         Get("OIDC_CLIENT_SECRET"),
			ExtraCertificates:    os.Getenv("NODE_EXTRA_CA_CERTS"),
			Issuer:               Get("OIDC_ISSUER"),
			LinkPasswordAccounts: Get("OIDC_LINK_PASSWORD_ACCOUNTS") == "true",
			RedirectURI:          Get("OIDC_REDIRECT_URI"),
			RequiredRole:         strings.TrimSpace(Get("OIDC_REQUIRED_ROLE")),
			Scopes:               setOr("OIDC_SCOPES", "openid profile email"),
			SessionMaxAge:        sessionMaxAge(env("OIDC_SESSION_MAX_AGE", "28800000")),
		},
		FrameAncestors:        setOr("FRAME_ANCESTORS", "'self'"),
		ConsoleOrigins:        consoleOrigins(Get("CONSOLE_ORIGINS")),
		ConsoleFrameAncestors: Get("CONSOLE_FRAME_ANCESTORS"),
		NASGames:              NASGames{Key: Get("NAS_GAMES_KEY"), URL: strings.TrimSuffix(Get("NAS_GAMES_URL"), "/")},
		OpenSignup:            Get("OPEN_SIGNUP") == "true",
		Port:                  port,
		SavesBackupPart:       savesBackupPart(Get("SAVES_BACKUP_PART_GB")),
		SavesQuota:            savesQuota(Get("SAVES_QUOTA_GB")),
		SignInAttempts:        signInAttempts(Get("SIGN_IN_ATTEMPTS")),
		StorageHost:           Get("STORAGE_HOST"),
		TrustedProxies:        trustedProxies(Get("TRUSTED_PROXIES")),
		TURN:                  TURN{Secret: Get("TURN_SECRET"), URLs: list(Get("TURN_URLS"))},
	}
}

// consoleOrigins reads CONSOLE_ORIGINS: origins (https://ds1.games.example) separated by commas or spaces. One that isn't
// an http or https origin, with nothing after its host and port, is left out, and said so
func consoleOrigins(value string) []string {
	var origins []string
	for _, entry := range strings.FieldsFunc(value, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' }) {
		parsed, err := url.Parse(entry)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" ||
			parsed.User != nil || (parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" || parsed.Fragment != "" {
			log.Printf("CONSOLE_ORIGINS: %q isn't an origin, so it's left out", entry)
			continue
		}
		origins = append(origins, parsed.Scheme+"://"+strings.ToLower(parsed.Host))
	}
	return origins
}

// The items of a comma-separated setting, without spaces or empty items
func list(value string) []string {
	var items []string
	for _, item := range strings.Split(value, ",") {
		if item = strings.TrimSpace(item); item != "" {
			items = append(items, item)
		}
	}
	return items
}

// DatabasePath is the library's database file
func (c Config) DatabasePath() string {
	return filepath.Join(c.Directories.Data, "retroassembly.sqlite")
}

// AuthMode is "oidc" when OIDC is set up, "local" (passwords) otherwise. Setting only part of OIDC is an error
func (c Config) AuthMode() (string, error) {
	values := []string{c.OIDC.Issuer, c.OIDC.ClientID, c.OIDC.ClientSecret}
	set := 0
	for _, value := range values {
		if value != "" {
			set++
		}
	}
	switch set {
	case 0:
		return "local", nil
	case len(values):
		return "oidc", nil
	default:
		return "", errors.New("OIDC issuer, client ID, and client secret must all be set")
	}
}

// resolve is Node's path.resolve(root, id): an absolute id is taken as it is
func resolve(root, id string) string {
	if filepath.IsAbs(id) {
		return filepath.Clean(id)
	}
	return filepath.Join(root, id)
}

// StoragePath is the path on disk of a stored file under directory, or false if its id would reach outside it. Ids
// come from request URLs, where "..%2F" arrives as "../", so an id like "../retroassembly.sqlite" must not be read
func StoragePath(directory, id string) (string, bool) {
	root, err := filepath.Abs(directory)
	if err != nil {
		return "", false
	}
	filePath := resolve(root, id)
	relative, err := filepath.Rel(root, filePath)
	// As in Node, any relative path starting with "..", which also refuses a file named like "..x" at the top
	if err != nil || relative == "." || strings.HasPrefix(relative, "..") || filepath.IsAbs(relative) {
		return "", false
	}
	return filePath, true
}

// FilePath is the path on disk of a stored file: in its kind's folder ("roms/nes/<id>.nes" is "nes/<id>.nes" in the
// games folder), or in the storage folder for anything else. Ids stay as they are wherever the folders are
func (c Config) FilePath(id string) (string, bool) {
	// Node's path.posix.normalize, which keeps a trailing slash
	normalized := path.Clean(id)
	if strings.HasSuffix(id, "/") && normalized != "/" {
		normalized += "/"
	}
	kind, rest, found := strings.Cut(normalized, "/")
	// A file in the games folder found on the server, where it is; with no such folder, nothing
	if kind == "library" {
		if c.Directories.Library == "" || !found {
			return "", false
		}
		return StoragePath(c.Directories.Library, rest)
	}
	kindDirectories := map[string]string{
		"attachments": c.Directories.Attachments,
		"bioses":      c.Directories.Bioses,
		"game-saves":  c.Directories.GameSaves,
		"roms":        c.Directories.Roms,
		"states":      c.Directories.States,
	}
	// "roms/" with nothing after it is refused, not looked for in the storage folder
	if directory, ok := kindDirectories[kind]; ok && found {
		return StoragePath(directory, rest)
	}
	return StoragePath(c.Directories.Storage, id)
}
