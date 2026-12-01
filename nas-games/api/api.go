// Package api is what RetroAssembly's app and its game service (nas-games) say to each other: the requests, the
// answers, the codes of what goes wrong, and the limits both keep. Both import it, from this one copy, so the two can't
// drift apart. It's a module of its own, with nothing beyond the standard library, so the app takes none of the
// service's dependencies.
package api

import (
	"errors"
	"regexp"
	"time"
)

// Version is the version of this API, told at GET /version. The app speaks to a service of the same version only:
// both are built from the same commit
const Version = 2

// CapabilityLinked is a service that starts linked DS consoles and gives a friend's console its player's save
const CapabilityLinked = "linked"

// About is what the service says of itself at GET /version
type About struct {
	API          int      `json:"api"`
	Capabilities []string `json:"capabilities"`
}

// The limits both keep
const (
	// The most a zip of a game's saves (a PSP's) may unpack to, and the most files it may hold
	MaxSaveUnpacked = 64 << 20
	MaxSaveFiles    = 1000
	// The most a game's save may be, given or collected: a zip of saves of at most MaxSaveUnpacked, which zip stores as
	// they are, plus its headers: 76 bytes and its name twice for each file, and 22 at the end, well under a MiB
	MaxSave = MaxSaveUnpacked + 1<<20
	// The most a request to start a game may be: its JSON, in which a save is base64, a third larger, and BIOS files
	MaxStartBody = 128 << 20
	// How many players one game takes
	MaxPlayers = 4
	// How long a player's place in a game waits for their answer
	AnswerWithin = 30 * time.Second
)

// StateID is the id of a save state: when it was taken
var StateID = regexp.MustCompile(`^[0-9]{8}-[0-9]{9}$`)

// SaveType is the kind of file an emulator keeps its own save in, as a DS's dsv: lower-case letters and digits
var SaveType = regexp.MustCompile(`^[a-z0-9]{1,8}$`)

// Game is a game running on the service, or one that ended in the last hour
type Game struct {
	Controls string `json:"controls"`
	Core     string `json:"core"`
	// Whether the game has ended. An ended game is kept until its last save is collected
	Ended bool   `json:"ended"`
	ID    string `json:"id"`
	// Whose library the game is in, and its id there, for its save to be kept with the player's others
	LibraryOwner string `json:"libraryOwner"`
	Platform     string `json:"platform"`
	Players      int    `json:"players"`
	Rom          string `json:"rom"`
	// The kind of file the emulator keeps its own save in, such as a DS's dsv, or nothing for one whose save the
	// frontend keeps
	SaveType  string    `json:"saveType,omitempty"`
	Started   time.Time `json:"started"`
	StartedBy string    `json:"startedBy"`
	Title     string    `json:"title"`
	// A console of a linked pair: which one, 1 for the starter's and 2 for a friend's, and the other's id
	Console    int    `json:"console,omitempty"`
	LinkedWith string `json:"linkedWith,omitempty"`
	// The emulator and kind of file the game's own save is kept as in the player's library, when not this game's own:
	// as the app asked, for a save that's the same as another emulator's
	KeepAsCore     string `json:"keepAsCore,omitempty"`
	KeepAsFileType string `json:"keepAsFileType,omitempty"`
	// For a friend's console of a linked pair, the player whose own save it was given, and whose it's kept as
	KeepFor *KeepFor `json:"keepFor,omitempty"`
}

// KeepFor is a player's copy of a game: whose library it's in, its id there, and the player
type KeepFor struct {
	LibraryOwner string `json:"libraryOwner"`
	Rom          string `json:"rom"`
	User         string `json:"user"`
}

// GiveSave is what a friend's console of a linked pair is given: their save, if they have one, and whose it's kept as
type GiveSave struct {
	Save    []byte  `json:"save,omitempty"`
	KeepFor KeepFor `json:"keepFor"`
}

// Start is what a game is started with: the emulator, and the game's file, relative to the games folder the app and the
// service share
type Start struct {
	// The player's BIOS files for the console, put in the emulator's system folder as the browser does
	Bioses   []File `json:"bioses,omitempty"`
	Controls string `json:"controls"`
	Core     string `json:"core"`
	// Every disc of a game on several, in order, this one among them: played from a list of them all
	Discs []Disc `json:"discs,omitempty"`
	File  string `json:"file"`
	// The game's own file name, which some emulators read its region or set from: arcade ones above all
	FileName     string `json:"fileName"`
	LibraryOwner string `json:"libraryOwner"`
	// The player's settings for the emulator, as the browser gives it them
	Options  map[string]string `json:"options,omitempty"`
	Platform string            `json:"platform"`
	Rom      string            `json:"rom"`
	// The player's latest save of the game, which it starts with: as bytes, so base64 in JSON
	Save []byte `json:"save,omitempty"`
	// The kind of file the emulator keeps its own save in, beside the game's name: a DS's dsv or sav
	SaveType  string `json:"saveType,omitempty"`
	StartedBy string `json:"startedBy"`
	Title     string `json:"title"`
	// Two consoles linked as by a DS's local wireless, each a game of its own with its own code, players and picture:
	// the second for a friend, who joins it with its code
	Linked bool `json:"linked,omitempty"`
	// The emulator and kind of file the game's own save is to be kept as in the player's library, passed back with the
	// game: the app's to decide, for a save another emulator's are the same as
	KeepAsCore     string `json:"keepAsCore,omitempty"`
	KeepAsFileType string `json:"keepAsFileType,omitempty"`
}

// File is a file by its name, with its content
type File struct {
	Content []byte `json:"content"`
	Name    string `json:"name"`
}

// Disc is one disc of a game on several: its file in the games folder, and its own name
type Disc struct {
	File     string `json:"file"`
	FileName string `json:"fileName"`
}

// State is a save state of a game
type State struct {
	ID      string    `json:"id"`
	Created time.Time `json:"created"`
	// Its size on the service, compressed
	Size int64 `json:"size"`
	// Kept by the service as it stopped the game, not by a player
	Auto bool `json:"auto,omitempty"`
}

// The codes of what the service refuses, as it answers them: {"code": …, "message": …}. The app puts each into the
// player's language; the message is for the logs
const (
	CodeBadRequest     = "server_bad_request"
	CodeNoEmulator     = "server_no_emulator"
	CodeNoGameFile     = "server_no_game_file"
	CodeNotFound       = "server_game_not_found"
	CodeNoPlayer       = "server_no_player"
	CodeGameFull       = "server_game_full"
	CodeLinked         = "server_linked_states"
	CodeBusy           = "server_busy"
	CodeAlreadyPlaying = "server_same_game"
	CodeGiven          = "server_save_given"
	CodeEnding         = "server_place_gone"
	CodeBadSave        = "server_save_unreadable"
	CodeSaveTooBig     = "server_save_too_large"
	CodeNoState        = "server_no_state"
	CodeNoPicture      = "server_no_picture"
	CodeFull           = "server_full"
	CodeFailed         = "server_failed"
	CodeRefused        = "server_refused"
)

// Failure is a refusal with its code: what the service answers, and what its own errors are
type Failure struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (f *Failure) Error() string { return f.Message }

// Fail is an error with a code
func Fail(code, message string) error { return &Failure{Code: code, Message: message} }

// CodeOf is an error's code, or fallback for one without
func CodeOf(err error, fallback string) string {
	var failure *Failure
	if errors.As(err, &failure) {
		return failure.Code
	}
	return fallback
}
