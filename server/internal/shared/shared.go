// Package shared is what the Go server knows from the app's TypeScript definitions, written by
// scripts/go-shared-data.ts.
package shared

import (
	_ "embed"
	"encoding/json"
)

//go:embed shared.json
var content []byte

// Language is one of the app's languages, with the messages the server writes in it
type Language struct {
	Code     string            `json:"code"`
	Messages map[string]string `json:"messages"`
}

// CDN is what the CDN cache needs to know
type CDN struct {
	// The fonts' paths on the CDN, which anyone may have cached
	FontPaths []string `json:"fontPaths"`
	// The folder libretro keeps each console's art in, when it has one
	LibretroNames map[string]string `json:"libretroNames"`
	// The GitHub repositories whose files anyone may have cached, at these versions only
	PinnedRepositories map[string]string `json:"pinnedRepositories"`
	// The files the prefetch downloads for its categories that don't depend on the library
	Prefetch struct {
		Assets  []string `json:"assets"`
		Shaders []string `json:"shaders"`
	} `json:"prefetch"`
}

// GameInfoPlatform is a console's names in LaunchBox's database and libretro's
type GameInfoPlatform struct {
	Launchbox string   `json:"launchbox"`
	Libretro  []string `json:"libretro"`
}

// Auth is what a new account's name and password may be
type Auth struct {
	MinPasswordLength int `json:"minPasswordLength"`
	Username          struct {
		MaxLength int `json:"maxLength"`
		MinLength int `json:"minLength"`
		// The input's pattern attribute, which the whole name must match
		Pattern string `json:"pattern"`
	} `json:"username"`
}

type Data struct {
	Auth Auth `json:"auth"`
	CDN  CDN  `json:"cdn"`
	// Every emulator the app runs in the browser
	Cores []string `json:"cores"`
	// The settings a player may give each emulator, and the values each may have, for the games the server runs
	CoreOptions map[string]map[string][]string `json:"coreOptions"`
	// The file extensions each console's games may have
	FileExtensions map[string][]string `json:"fileExtensions"`
	// Each console's names in the game info database
	GameInfoPlatforms map[string]GameInfoPlatform `json:"gameInfoPlatforms"`
	// Each language's date format, for reading dates typed in it
	DateFormats     map[string]string `json:"dateFormats"`
	DefaultLanguage string            `json:"defaultLanguage"`
	// The settings a user starts with, before their own
	DefaultPreference json.RawMessage `json:"defaultPreference"`
	// The languages, in the app's order
	Languages []Language `json:"languages"`
	// The consoles whose games come on several discs, which are grouped into one game
	MultiDiscConsoles []string `json:"multiDiscConsoles"`
	// The key of each console's name in the translations
	PlatformNames map[string]string `json:"platformNames"`
	// How many controllers each console takes, as many as play a game together
	// The consoles whose pages are sent with cross-origin isolation headers too, where linked games are offered: their
	// linked games run the other consoles on threads
	LinkedThreadedConsoles []string       `json:"linkedThreadedConsoles"`
	PlatformPlayers        map[string]int `json:"platformPlayers"`
	// Every console, in the app's usual order
	Platforms []string `json:"platforms"`
	// The longest search, in UTF-16 code units
	SearchLength int `json:"searchLength"`
	// The consoles whose game pages are sent with cross-origin isolation headers
	ThreadedConsoles []string `json:"threadedConsoles"`
}

func Load() (Data, error) {
	var data Data
	err := json.Unmarshal(content, &data)
	return data, err
}
