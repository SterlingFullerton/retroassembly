package library

import (
	"testing"
)

var scanConsoles = map[string][]string{
	"gb": {".gb", ".zip"}, "gba": {".gba", ".zip"}, "gbc": {".gb", ".gbc", ".zip"}, "nes": {".nes", ".zip"},
	"psp": {".iso", ".cso"}, "psx": {".chd"}, "snes": {".sfc", ".smc", ".zip"}, "genesis": {".md", ".zip"},
	"megadrive": {".md", ".zip"}, "gc": {".iso", ".rvz", ".gcz", ".ciso"},
	"wii": {".iso", ".rvz", ".gcz", ".wbfs", ".ciso"},
}

func knownScanConsole(name string) bool {
	_, ok := scanConsoles[name]
	return ok
}

func TestScanFile(t *testing.T) {
	for relative, want := range map[string]ScannedFile{
		"NES/Quest (USA).nes": {Platform: "nes"},
		"Nintendo - Super Nintendo Entertainment System/Quest.sfc": {Platform: "snes"},
		"roms/Game Boy Color/Quest.gbc":                            {Platform: "gbc"},
		"Sony - PlayStation Portable/Quest.iso":                    {Platform: "psp"},
		"PlayStation/Quest (Disc 1).chd":                           {Platform: "psx"},
		"Sega Genesis/Quest.md":                                    {Platform: "genesis"},
		"Mega Drive/Quest.md":                                      {Platform: "megadrive"},
		"GameCube/Quest (USA).rvz":                                 {Platform: "gc"},
		"Nintendo - GameCube/Quest.iso":                            {Platform: "gc"},
		"Nintendo Wii/Quest.wbfs":                                  {Platform: "wii"},
		"wii/Quest.rvz":                                            {Platform: "wii"},
		// Only the Wii's games come as .wbfs; a disc of either console's needs its folder
		"misc/Quest.wbfs": {Platform: "wii"},
		"misc/Quest.rvz":  {},
		// The nearest folder with a console's name
		"snes/hacks/nes/Quest.nes": {Platform: "nes"},
		// No console's folder: the one console with the extension, and none when more than one has it
		"misc/Quest.gba":                {Platform: "gba"},
		"misc/Quest.gb":                 {},
		"misc/Quest.md":                 {},
		"Quest.zip":                     {},
		"notes/readme.txt":              {},
		"bios/psx/scph5501.bin":         {Bios: true, Platform: "psx"},
		"PlayStation/BIOS/scph5501.bin": {Bios: true, Platform: "psx"},
		"system/scph5501.bin":           {Bios: true},
	} {
		if got := ScanFile(relative, knownScanConsole, scanConsoles); got != want {
			t.Errorf("%s: %+v, want %+v", relative, got, want)
		}
	}
}

func TestConsoleFolderNamesAreEachOneConsoles(t *testing.T) {
	seen := map[string]string{}
	for console, names := range consoleFolderNames {
		for _, name := range append([]string{folderKey(console)}, names...) {
			if other, ok := seen[name]; ok && other != console {
				t.Errorf("%q names both %s and %s", name, other, console)
			}
			seen[name] = console
		}
	}
}

func TestConsoleOfFolderOnlyKnown(t *testing.T) {
	if got := ConsoleOfFolder("Nintendo 64", knownScanConsole); got != "" {
		t.Errorf("a console the app doesn't have: %q", got)
	}
	if got := ConsoleOfFolder("Nintendo - Game Boy Advance", knownScanConsole); got != "gba" {
		t.Errorf("got %q", got)
	}
}
