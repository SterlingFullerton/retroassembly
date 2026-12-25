package library

import (
	"path"
	"strings"
	"unicode"
)

// The names a folder of one console's games commonly has, besides the app's own name for the console: those of other
// front ends and of the console itself, written any way (see folderKey). A name with its maker in front, such as
// "Nintendo - Game Boy" (as No-Intro names its sets), is found without it too
var consoleFolderNames = map[string][]string{
	"arcade":          {"mame", "fbneo", "fba", "finalburn", "finalburnneo", "neogeo"},
	"atari2600":       {"2600", "atari2600", "vcs"},
	"atari5200":       {"5200", "atari5200"},
	"atari7800":       {"7800", "atari7800", "prosystem"},
	"atarilynx":       {"lynx", "atarilynx"},
	"channelf":        {"channelf", "fairchildchannelf"},
	"colecovision":    {"coleco", "colecovision"},
	"famicom":         {"famicom", "fc"},
	"fds":             {"fds", "famicomdisksystem", "disksystem"},
	"gameandwatch":    {"gameandwatch", "gw"},
	"gamegear":        {"gamegear", "gg"},
	"gb":              {"gameboy"},
	"gba":             {"gameboyadvance"},
	"gbc":             {"gameboycolor"},
	"gc":              {"gamecube", "ngc", "gcn", "dolphin"},
	"genesis":         {"genesis", "segagenesis", "md"},
	"megadrive":       {"megadrive", "segamegadrive"},
	"n64":             {"nintendo64", "n64"},
	"nds":             {"ds", "nintendods"},
	"nes":             {"nes", "nintendoentertainmentsystem"},
	"ngp":             {"neogeopocket", "ngp"},
	"ngpc":            {"neogeopocketcolor", "ngpc"},
	"odyssey2":        {"odyssey2", "magnavoxodyssey2", "odyssey"},
	"pcengine":        {"pcengine", "pce", "turbografx16", "turbografx", "tg16"},
	"psp":             {"psp", "playstationportable"},
	"psx":             {"psx", "ps1", "playstation", "playstation1"},
	"sega32x":         {"32x", "sega32x"},
	"sg-1000":         {"sg1000", "segasg1000"},
	"sfc":             {"sfc", "superfamicom"},
	"sms":             {"sms", "mastersystem", "segamastersystem", "markiii"},
	"snes":            {"snes", "supernintendo", "supernintendoentertainmentsystem", "supernes"},
	"vb":              {"vb", "virtualboy"},
	"videopac":        {"videopac", "philipsvideopac"},
	"wii":             {"wii", "nintendowii", "revolution"},
	"wonderswan":      {"wonderswan", "ws"},
	"wonderswancolor": {"wonderswancolor", "wsc"},
}

// The makers a console's folder may be named with in front of its name
var consoleMakers = []string{
	"atari", "bandai", "coleco", "fairchild", "magnavox", "nec", "nintendo", "philips", "sega", "snk", "sony",
}

// folderKey is a folder's name as it's compared: in lower case, with only its letters and digits
func folderKey(name string) string {
	var key strings.Builder
	for _, character := range strings.ToLower(name) {
		if unicode.IsLetter(character) || unicode.IsDigit(character) {
			key.WriteRune(character)
		}
	}
	return key.String()
}

// ConsoleOfFolder is the console a folder's name is of, among those `known`, or "" for none
func ConsoleOfFolder(name string, known func(string) bool) string {
	key := folderKey(name)
	if key == "" {
		return ""
	}
	candidates := []string{key}
	for _, maker := range consoleMakers {
		if rest, ok := strings.CutPrefix(key, maker); ok && rest != "" {
			candidates = append(candidates, rest)
		}
	}
	for _, candidate := range candidates {
		for console, names := range consoleFolderNames {
			if !known(console) {
				continue
			}
			if candidate == folderKey(console) {
				return console
			}
			for _, each := range names {
				if candidate == each {
					return console
				}
			}
		}
	}
	return ""
}

// IsBiosFolder tells whether a folder's name says it holds BIOS files
func IsBiosFolder(name string) bool {
	key := folderKey(name)
	return key == "bios" || key == "bioses" || key == "firmware" || key == "system"
}

// ScannedFile is what a file in the games folder on the server is taken for, from the folders it's in and its
// extension: a console's game or BIOS file, or nothing
type ScannedFile struct {
	Bios     bool
	Platform string
}

// ScanFile is what a file found in the games folder on the server is, by its path inside it, written with "/". Its
// console is that of the nearest folder above it with a console's name; with none, the one console whose games have
// its extension, when only one has. A file in a BIOS folder is a BIOS file of the console its folders name
func ScanFile(relative string, known func(string) bool, extensions map[string][]string) ScannedFile {
	folders := strings.Split(path.Dir(relative), "/")
	var found ScannedFile
	for index := len(folders) - 1; index >= 0; index-- {
		folder := folders[index]
		if folder == "." {
			continue
		}
		if IsBiosFolder(folder) {
			found.Bios = true
			continue
		}
		if found.Platform == "" {
			found.Platform = ConsoleOfFolder(folder, known)
		}
	}
	if found.Platform != "" || found.Bios {
		return found
	}
	extension := strings.ToLower(path.Ext(relative))
	if extension == "" || extension == ".zip" {
		return found
	}
	for console, each := range extensions {
		if !known(console) {
			continue
		}
		for _, candidate := range each {
			if candidate != extension {
				continue
			}
			if found.Platform != "" {
				// More than one console has it
				return ScannedFile{}
			}
			found.Platform = console
		}
	}
	return found
}
