package cdn

import (
	"image"
	"image/color"
	"testing"
)

func TestScaleDown(t *testing.T) {
	// Halves of black and white side by side: each scaled pixel on the line between them is their average
	picture := image.NewNRGBA(image.Rect(0, 0, 2704, 2028))
	for y := range 2028 {
		for x := range 2704 {
			shade := uint8(0)
			if x >= 1352 {
				shade = 255
			}
			picture.Set(x, y, color.NRGBA{R: shade, G: shade, B: shade, A: 255})
		}
	}
	scaled := scaleDown(picture, 960)
	if size := scaled.Bounds().Size(); size != image.Pt(960, 720) {
		t.Fatalf("scaled to %v, want 960x720", size)
	}
	if left, right := scaled.At(0, 0).(color.NRGBA), scaled.At(959, 719).(color.NRGBA); left.R != 0 || right.R != 255 || right.A != 255 {
		t.Fatalf("the corners: %v and %v", left, right)
	}

	tall := scaleDown(image.NewNRGBA(image.Rect(0, 0, 512, 1536)), 960)
	if size := tall.Bounds().Size(); size != image.Pt(320, 960) {
		t.Fatalf("a tall picture scaled to %v, want 320x960", size)
	}
	small := image.NewNRGBA(image.Rect(0, 0, 480, 272))
	if scaleDown(small, 960) != image.Image(small) || scaleDown(picture, 0) != image.Image(picture) {
		t.Fatal("a picture that fits, or no limit, keeps its size")
	}
}
