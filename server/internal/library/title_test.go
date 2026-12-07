package library

import (
	"encoding/json"
	"os"
	"testing"
)

// The browser makes titles with getRomGoodcodes (src/utils/client/library.ts); testdata/titles.json is what it makes
// for these games, held to it by a browser test (tests/unit/game-name.test.ts). The server must make the same
func TestTitlesMatchTheBrowser(t *testing.T) {
	content, err := os.ReadFile("testdata/titles.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Rom struct {
			FileName        string          `json:"fileName"`
			GameTitle       *string         `json:"gameTitle"`
			Platform        string          `json:"platform"`
			RawGameMetadata json.RawMessage `json:"rawGameMetadata"`
		} `json:"rom"`
		Title string `json:"title"`
	}
	if err := json.Unmarshal(content, &cases); err != nil {
		t.Fatal(err)
	}
	for _, each := range cases {
		rom := Object{{Key: "fileName", Value: each.Rom.FileName}, {Key: "platform", Value: each.Rom.Platform}}
		if each.Rom.GameTitle != nil {
			rom = append(rom, Field{Key: "gameTitle", Value: *each.Rom.GameTitle})
		}
		if each.Rom.RawGameMetadata != nil {
			rom = append(rom, Field{Key: "rawGameMetadata", Value: each.Rom.RawGameMetadata})
		}
		if got := RomTitle(rom); got != each.Title {
			t.Errorf("%q: the server makes %q, the browser %q", each.Rom.FileName, got, each.Title)
		}
	}
}
