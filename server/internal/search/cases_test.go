package search

import (
	"slices"
	"sort"
	"testing"
)

// The cases the browser's own copy of search was tested with, before the server alone searched

var caseLibrary = []Game{
	{FileName: "Super Mario World (USA).sfc"},
	{FileName: "Super Mario 64 (USA).z64"},
	{FileName: "Mario Kart 64 (USA).z64"},
	{FileName: "Dr. Mario (World).nes"},
	{FileName: "Monster Truck Racing in Orbit (USA).nes"},
	{FileName: "Legend of Zelda, The - A Link to the Past (USA).sfc"},
	{FileName: "Pokemon - Diamond Version (USA).nds", GameName: "Pokémon Diamond"},
	{FileName: "Spider-Man (USA).gba"},
	{FileName: "Assassin's Creed II - Discovery.nds"},
	{FileName: "Ed, Edd n Eddy - Jawbreakers! (USA).gba"},
	{FileName: "Tetris (World).gb", GameDeveloper: "Nintendo"},
}

// searchCases is the titles a search finds in caseLibrary, best first, the shorter first between equals
func searchCases(query string) []string {
	type found struct {
		name  string
		score int
	}
	var results []found
	for _, game := range caseLibrary {
		if score := Score(game, query); score > 0 {
			results = append(results, found{Title(game.FileName), score})
		}
	}
	sort.SliceStable(results, func(i, j int) bool {
		if results[i].score != results[j].score {
			return results[i].score > results[j].score
		}
		return len(results[i].name) < len(results[j].name)
	})
	names := make([]string, len(results))
	for i, result := range results {
		names[i] = result.name
	}
	return names
}

func TestSearchCases(t *testing.T) {
	if got := NormalizeText("Pokémon: Let's Go & Fly!"); got != "pokemon lets go and fly" {
		t.Errorf("NormalizeText: %q", got)
	}
	for fileName, want := range map[string]string{
		"Legend of Zelda, The (USA) (Rev 1).sfc": "Legend of Zelda, The", "Dr. Mario.nes": "Dr. Mario",
	} {
		if got := Title(fileName); got != want {
			t.Errorf("Title(%q) = %q, want %q", fileName, got, want)
		}
	}
	for query, want := range map[string][]string{
		// Not titles that only contain the letters typed, and the words together above the same words apart
		"mario": {"Dr. Mario", "Mario Kart 64", "Super Mario 64", "Super Mario World"},
		// Initials
		"sm64": {"Super Mario 64"},
		// Every word, in any order, as the start of a word
		"zel lin":             {"Legend of Zelda, The - A Link to the Past"},
		"64 kart":             {"Mario Kart 64"},
		"the legend of zelda": {"Legend of Zelda, The - A Link to the Past"},
		// Without accents, spaces or punctuation
		"pokemon diamond": {"Pokemon - Diamond Version"},
		"spiderman":       {"Spider-Man"},
		"assassins creed": {"Assassin's Creed II - Discovery"},
		"ed edd and eddy": nil,
		"ed edd n eddy":   {"Ed, Edd n Eddy - Jawbreakers!"},
		// By developer
		"nintendo": {"Tetris"},
	} {
		if got := searchCases(query); !slices.Equal(got, want) {
			t.Errorf("%q found %q, want %q", query, got, want)
		}
	}
	for _, each := range []struct {
		fileName, query string
		want            int
	}{
		{"Mario Kart 64.z64", "mario kart", 80},
		{"Kart Mario.z64", "mario kart", 60},
		{"Mario Kart 64.z64", "mario kart 64", 100},
		{"Final Fantasy VIII.chd", "ff7", 0},
		{"Constructor (Europe).psx", "cons", 80},
	} {
		if got := Score(Game{FileName: each.fileName}, each.query); got != each.want {
			t.Errorf("Score(%q, %q) = %d, want %d", each.fileName, each.query, got, each.want)
		}
	}
	// Roman numerals as numbers
	finalFantasy := Game{FileName: "Final Fantasy VII (USA) (Disc 1).chd"}
	if Score(finalFantasy, "ff7") == 0 || Score(finalFantasy, "final fantasy 7") == 0 {
		t.Error("Final Fantasy VII not found as ff7 or final fantasy 7")
	}
	// A developer's game below games named that way
	if Score(caseLibrary[10], "nintendo") >= Score(caseLibrary[0], "super mario") {
		t.Error("a developer's game ranks as high as a named one")
	}
}
