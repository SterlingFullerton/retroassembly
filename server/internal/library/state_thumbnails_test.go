package library

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"

	"github.com/gen2brain/webp"
)

// screenshotPNG is a picture with a game screenshot's detail, drawn twice its size as the browser sends it: one PNG
// keeps larger than WebP. (A smooth gradient is the other way round: PNG keeps it smaller, so it's kept as PNG)
func screenshotPNG(t *testing.T) []byte {
	t.Helper()
	return screenshotPNGSized(t, 512, 480)
}

func screenshotPNGSized(t *testing.T, width, height int) []byte {
	t.Helper()
	picture := image.NewRGBA(image.Rect(0, 0, width, height))
	seed := uint32(1)
	for y := 0; y < height; y += 2 {
		for x := 0; x < width; x += 2 {
			seed = seed*1_664_525 + 1_013_904_223
			shade := color.RGBA{R: uint8(seed >> 24), G: uint8(seed >> 16), B: uint8(x / 2), A: 255}
			for _, at := range [][2]int{{0, 0}, {1, 0}, {0, 1}, {1, 1}} {
				picture.Set(x+at[0], y+at[1], shade)
			}
		}
	}
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, picture); err != nil {
		t.Fatal(err)
	}
	return encoded.Bytes()
}

func isWebP(content []byte) bool {
	return len(content) > 12 && string(content[:4]) == "RIFF" && string(content[8:12]) == "WEBP"
}

func TestNewStatePicturesAreKeptAsWebP(t *testing.T) {
	ctx := context.Background()
	scope := savesScope(t, "owner")
	screenshot := screenshotPNG(t)

	state, err := CreateState(ctx, scope, NewState{Core: "fceumm", Rom: "rom1", State: strings.NewReader("s"),
		Thumbnail: bytes.NewReader(screenshot), Type: "manual"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(state.ThumbnailFileID, ".webp") {
		t.Fatalf("kept as %s, want a .webp", state.ThumbnailFileID)
	}
	kept, err := scope.Storage.Read(state.ThumbnailFileID)
	if err != nil || !isWebP(kept) || len(kept) >= len(screenshot) {
		t.Fatalf("the WebP: %d bytes from %d, %v", len(kept), len(screenshot), err)
	}

	// A picture that can't be converted is kept as it came
	odd, err := CreateState(ctx, scope, NewState{Core: "fceumm", Rom: "rom1", State: strings.NewReader("s"),
		Thumbnail: strings.NewReader("not a picture"), Type: "manual"})
	if err != nil || !strings.HasSuffix(odd.ThumbnailFileID, ".png") {
		t.Fatalf("kept as %s, %v", odd.ThumbnailFileID, err)
	}
	if kept, _ := scope.Storage.Read(odd.ThumbnailFileID); string(kept) != "not a picture" {
		t.Fatalf("kept %q", kept)
	}
}

func TestLargeStatePicturesAreScaledDown(t *testing.T) {
	ctx := context.Background()
	scope := savesScope(t, "owner")

	// A PSP game played full screen on a large display; a DS game's two screens at twice their size are kept as they are
	for _, each := range []struct{ width, height, wantWidth, wantHeight int }{{2704, 2028, 960, 720}, {512, 768, 512, 768}} {
		state, err := CreateState(ctx, scope, NewState{Core: "fceumm", Rom: "rom1", State: strings.NewReader("s"),
			Thumbnail: bytes.NewReader(screenshotPNGSized(t, each.width, each.height)), Type: "manual"})
		if err != nil {
			t.Fatal(err)
		}
		kept, err := scope.Storage.Read(state.ThumbnailFileID)
		if err != nil {
			t.Fatal(err)
		}
		size, err := webp.DecodeConfig(bytes.NewReader(kept))
		if err != nil || size.Width != each.wantWidth || size.Height != each.wantHeight {
			t.Fatalf("a %dx%d screenshot is kept at %dx%d, want %dx%d: %v", each.width, each.height, size.Width, size.Height,
				each.wantWidth, each.wantHeight, err)
		}
	}
}

func TestOlderStatePicturesAreConvertedOnce(t *testing.T) {
	ctx := context.Background()
	scope := savesScope(t, "owner")
	screenshot := screenshotPNG(t)

	// Two saves kept as PNG before pictures were kept as WebP: one a real screenshot, one that can't be converted
	older, err := CreateState(ctx, scope, NewState{Core: "fceumm", Rom: "rom1", State: strings.NewReader("s"),
		Thumbnail: strings.NewReader("placeholder"), Type: "manual"})
	if err != nil {
		t.Fatal(err)
	}
	if err := scope.Storage.Put(older.ThumbnailFileID, bytes.NewReader(screenshot)); err != nil {
		t.Fatal(err)
	}
	odd, err := CreateState(ctx, scope, NewState{Core: "fceumm", Rom: "rom1", State: strings.NewReader("s"),
		Thumbnail: strings.NewReader("not a picture"), Type: "manual"})
	if err != nil {
		t.Fatal(err)
	}

	converted, saved, err := ConvertStateThumbnails(ctx, scope.Database, scope.Storage)
	if err != nil || converted != 1 || saved <= 0 {
		t.Fatalf("converted %d, saving %d bytes: %v", converted, saved, err)
	}
	states, _ := GetStates(ctx, scope, StatesQuery{Rom: "rom1", Type: "manual"})
	byID := map[string]string{}
	for _, state := range states {
		byID[state.ID] = state.ThumbnailFileID
	}
	webPFileID := strings.TrimSuffix(older.ThumbnailFileID, ".png") + ".webp"
	if byID[older.ID] != webPFileID {
		t.Fatalf("the save points at %s, want %s", byID[older.ID], webPFileID)
	}
	if kept, err := scope.Storage.Read(webPFileID); err != nil || !isWebP(kept) {
		t.Fatalf("the WebP: %v", err)
	}
	if scope.Storage.Exists(older.ThumbnailFileID) {
		t.Fatal("the PNG is deleted once the save points at its WebP")
	}
	if byID[odd.ID] != odd.ThumbnailFileID || !scope.Storage.Exists(odd.ThumbnailFileID) {
		t.Fatalf("a picture that can't be converted is left as it is: %s", byID[odd.ID])
	}

	// Once is enough
	if converted, _, err := ConvertStateThumbnails(ctx, scope.Database, scope.Storage); err != nil || converted != 0 {
		t.Fatalf("converted again: %d, %v", converted, err)
	}
}
