package config

import (
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"retroassembly/server/internal/jsnum"
)

func TestFilePath(t *testing.T) {
	// The folders as the settings hold them, under a folder of the test's own: on Windows an absolute path is on its
	// drive's root, so the settings there hold "C:\games"-style paths, and the answers are built with filepath too
	root := t.TempDir()
	under := func(parts ...string) string { return filepath.Join(append([]string{root}, parts...)...) }
	c := Config{Directories: Directories{
		Attachments: under("art", "attachments"),
		Bioses:      under("storage", "bioses"),
		GameSaves:   under("storage", "game-saves"),
		Roms:        under("games"),
		States:      under("storage", "states"),
		Storage:     under("storage"),
	}}
	// An id that's absolute on this platform is taken as it is and so refused, as it reaches outside the folders:
	// "/etc/passwd" is absolute only on Unix, while on Windows a drive-lettered path is
	absolute := "/etc/passwd"
	if runtime.GOOS == "windows" {
		absolute = `C:\Windows\win.ini`
	}
	cases := []struct {
		id   string
		want string
		ok   bool
	}{
		// What the Node server's getFilePath answers for each, with the same folders
		{"roms/nes/abc.nes", under("games", "nes", "abc.nes"), true},
		{"attachments/u1/nes/r1/x.png", under("art", "attachments", "u1", "nes", "r1", "x.png"), true},
		{"states/u1/x.state", under("storage", "states", "u1", "x.state"), true},
		{"other/file.txt", under("storage", "other", "file.txt"), true},
		{"roms/../../retroassembly.sqlite", "", false},
		{"roms/nes/../../../retroassembly.sqlite", "", false},
		{"../retroassembly.sqlite", "", false},
		{absolute, "", false},
		{"roms/", "", false},
		{"roms", under("storage", "roms"), true},
		{"", "", false},
		{"roms/..x", "", false},
		{"./roms/nes/a.nes", under("games", "nes", "a.nes"), true},
		{"roms//nes/a.nes", under("games", "nes", "a.nes"), true},
		{"bioses/../roms/x", under("games", "x"), true},
		{"storage/../x", under("storage", "x"), true},
	}
	for _, test := range cases {
		got, ok := c.FilePath(test.id)
		if ok != test.ok || (ok && got != test.want) {
			t.Errorf("FilePath(%q) = %q, %v; want %q, %v", test.id, got, ok, test.want, test.ok)
		}
	}
}

func TestAuthMode(t *testing.T) {
	if mode, err := (Config{}).AuthMode(); mode != "local" || err != nil {
		t.Errorf("no OIDC: %q, %v", mode, err)
	}
	if mode, err := (Config{OIDC: OIDC{ClientID: "a", ClientSecret: "b", Issuer: "c"}}).AuthMode(); mode != "oidc" || err != nil {
		t.Errorf("OIDC: %q, %v", mode, err)
	}
	if _, err := (Config{OIDC: OIDC{Issuer: "c"}}).AuthMode(); err == nil {
		t.Error("part of OIDC set should be an error")
	}
}

// Whole numbers are read as the Node server read them, Math.trunc(Number(value)), and nothing for anything else
func TestWholeNumber(t *testing.T) {
	for value, want := range map[string]int{
		"8080": 8080, " 8080 ": 8080, "8080.9": 8080, "8e3": 8000, "0x1f40": 8000, "010": 10, "": 0, "abc": 0,
		"80 80": 0, "1_000": 0, "Infinity": 0,
	} {
		if got, _ := jsnum.Whole(value); got != want {
			t.Errorf("Whole(%q) = %d, want %d", value, got, want)
		}
	}
}

// Each setting is read by its short name, or by its old name when only that is set; the short name wins when both are
func TestSettingNames(t *testing.T) {
	t.Setenv("ROMS_DIR", "/games")
	t.Setenv("RETROASSEMBLY_RUN_TIME_ROMS_DIRECTORY", "/old-games")
	t.Setenv("RETROASSEMBLY_RUN_TIME_STATES_DIRECTORY", "/old-states")
	t.Setenv("RETROASSEMBLY_RUN_TIME_MAX_AUTO_STATES_PER_ROM", "5")
	t.Setenv("CDN_CACHE", "true")
	t.Setenv("RETROASSEMBLY_RUN_TIME_PORT", "9000")
	t.Setenv("OIDC_SCOPES", "")
	t.Setenv("RETROASSEMBLY_RUN_TIME_OIDC_SCOPES", "openid")
	c := Load()
	if c.Directories.Roms != "/games" {
		t.Errorf("Roms = %q, want the short name's /games", c.Directories.Roms)
	}
	if c.Directories.States != "/old-states" {
		t.Errorf("States = %q, want the old name's /old-states", c.Directories.States)
	}
	if c.MaxAutoStatesPerRom != 5 || !c.CDNCache || c.Port != 9000 {
		t.Errorf("MaxAutoStatesPerRom %d, CDNCache %v, Port %d; want 5, true, 9000", c.MaxAutoStatesPerRom, c.CDNCache, c.Port)
	}
	// Set to nothing by its short name is still set, as before with the old name alone
	if c.OIDC.Scopes != "" {
		t.Errorf("Scopes = %q, want empty", c.OIDC.Scopes)
	}
	for name, old := range Names {
		if !strings.HasPrefix(old, "RETROASSEMBLY_") || strings.HasPrefix(name, "RETROASSEMBLY_") {
			t.Errorf("%s: old name %s", name, old)
		}
	}
	for name := range DirectorySettings {
		if _, known := Names[name]; !known {
			t.Errorf("directory setting %s has no entry in Names", name)
		}
	}
}

func TestRecheckDays(t *testing.T) {
	for value, want := range map[string]float64{"": 30, "0": 0, "7": 7, " 365 ": 365, "-1": 30, "never": 30, "1.5": 1.5} {
		if got := recheckDays(value); got != want {
			t.Errorf("recheckDays(%q) = %v, want %v", value, got, want)
		}
	}
}

func TestTrustedProxies(t *testing.T) {
	read := trustedProxies(" 192.168.2.16, 172.16.0.0/12 fd00::/8,::ffff:10.0.0.1 nonsense 10.1.2.3/40")
	want := []string{"192.168.2.16/32", "172.16.0.0/12", "fd00::/8", "10.0.0.1/32"}
	if len(read) != len(want) {
		t.Fatalf("read %v, want %v", read, want)
	}
	for i, prefix := range read {
		if prefix.String() != want[i] {
			t.Errorf("%d: %s, want %s", i, prefix, want[i])
		}
	}
	if len(trustedProxies("")) != 0 {
		t.Error("none set, some trusted")
	}
}

func TestSavesBackupPart(t *testing.T) {
	for value, want := range map[string]int64{"": 1 << 30, "2": 2 << 30, "0": 0, "0.5": 1 << 29, "-1": 1 << 30, "lots": 1 << 30} {
		if got := savesBackupPart(value); got != want {
			t.Errorf("%q: %d, want %d", value, got, want)
		}
	}
}

func TestSavesQuota(t *testing.T) {
	for value, want := range map[string]int64{"": 10 << 30, "2": 2 << 30, "0": 0, "0.5": 1 << 29, "-1": 10 << 30, "lots": 10 << 30} {
		if got := savesQuota(value); got != want {
			t.Errorf("%q: %d, want %d", value, got, want)
		}
	}
}

func TestConsoleOrigins(t *testing.T) {
	read := consoleOrigins(" https://DS1.games.example, https://ds2.games.example/ http://c3.localhost:8010 " +
		"ftp://x.example https://ds4.games.example/path nonsense https://user@ds5.games.example https://ds6.games.example?a")
	want := []string{"https://ds1.games.example", "https://ds2.games.example", "http://c3.localhost:8010"}
	if strings.Join(read, " ") != strings.Join(want, " ") {
		t.Errorf("read %v, want %v", read, want)
	}
	if len(consoleOrigins("")) != 0 {
		t.Error("none set, some read")
	}
}

// The limits are read once, as whole numbers, and sent to the browser as they are: an odd value is the default
func TestLimits(t *testing.T) {
	for value, want := range map[string][3]int{
		"":    {20, 0, 1000},
		"5":   {5, 5, 5},
		"2.5": {2, 2, 2},
		"0":   {20, 0, 1000},
		"-3":  {20, 0, 1000},
		"abc": {20, 0, 1000},
	} {
		t.Setenv("MAX_AUTO_STATES", value)
		t.Setenv("MAX_ROMS", value)
		t.Setenv("MAX_UPLOAD", value)
		c := Load()
		if got := [3]int{c.MaxAutoStatesPerRom, c.MaxRomCount, c.MaxUploadAtOnce}; got != want {
			t.Errorf("%q: auto states, games, upload = %v, want %v", value, got, want)
		}
	}
}
