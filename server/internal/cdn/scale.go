package cdn

import (
	"image"
	"image/draw"
)

// scaleDown is a picture shrunk so its longer side is at most longest, each pixel the average of the pixels it covers;
// a picture that fits already is returned as it is
func scaleDown(picture image.Image, longest int) image.Image {
	bounds := picture.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if longest <= 0 || (width <= longest && height <= longest) {
		return picture
	}
	newWidth, newHeight := longest, max(1, height*longest/width)
	if height > width {
		newWidth, newHeight = max(1, width*longest/height), longest
	}

	source := image.NewNRGBA(image.Rect(0, 0, width, height))
	draw.Draw(source, source.Bounds(), picture, bounds.Min, draw.Src)
	scaled := image.NewNRGBA(image.Rect(0, 0, newWidth, newHeight))
	for y := range newHeight {
		top, bottom := y*height/newHeight, max((y+1)*height/newHeight, y*height/newHeight+1)
		for x := range newWidth {
			left, right := x*width/newWidth, max((x+1)*width/newWidth, x*width/newWidth+1)
			var sums [4]int
			for sourceY := top; sourceY < bottom; sourceY++ {
				row := source.Pix[sourceY*source.Stride+left*4 : sourceY*source.Stride+right*4]
				for at := 0; at < len(row); at += 4 {
					sums[0] += int(row[at])
					sums[1] += int(row[at+1])
					sums[2] += int(row[at+2])
					sums[3] += int(row[at+3])
				}
			}
			count := (bottom - top) * (right - left)
			pixel := scaled.Pix[y*scaled.Stride+x*4:]
			for channel := range 4 {
				pixel[channel] = uint8((sums[channel] + count/2) / count)
			}
		}
	}
	return scaled
}
