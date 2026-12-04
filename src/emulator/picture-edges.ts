import { type DrawingContext, watchDraws } from './draw-watch.ts'
import type { PictureArea } from './game-picture.ts'

// Black an emulator leaves at the edges of its own picture: the N64's GLideN64 puts a few columns of it either side of
// some games' pictures, as it maps the console's screen output. Found by reading a few lines of a frame once it's
// drawn, so whoever shows the picture can trim it away

/** The black at each edge of a picture, as a share of the picture's width or height */
export interface PictureEdges {
  bottom: number
  left: number
  right: number
  top: number
}

export const noEdges: PictureEdges = { bottom: 0, left: 0, right: 0, top: 0 }

// Darker than this, a pixel is black; wider than this share of the picture, black at an edge is taken to be the
// picture's own, and kept
const darkest = 16
const widest = 0.05
// The lines read across the picture, each way, as shares of it
const lines = [0.25, 0.5, 0.75]

/** A black run's share of a line, or none where it's too wide to be the emulator's */
function edgeShare(run: number, size: number) {
  return run / size <= widest ? run / size : 0
}

/** How many of a line's `count` pixels are black, counted in from its start or its end */
function blackRun(pixels: Uint8Array, count: number, from: 'end' | 'start') {
  let run = 0
  while (run < count) {
    const index = (from === 'start' ? run : count - 1 - run) * 4
    if (pixels[index] + pixels[index + 1] + pixels[index + 2] > darkest * 3) {
      break
    }
    run += 1
  }
  return run
}

function read(context: DrawingContext, area: PictureArea): PictureEdges | undefined {
  const canvasWidth = context.drawingBufferWidth
  const canvasHeight = context.drawingBufferHeight
  // The picture's rectangle in the drawing system's pixels, which count up from the canvas's bottom
  const x = Math.round(area.left * canvasWidth)
  const width = Math.round(area.width * canvasWidth)
  const height = Math.round(area.height * canvasHeight)
  const y = Math.round((1 - area.top - area.height) * canvasHeight)
  if (width < 8 || height < 8) {
    return noEdges
  }
  const row = new Uint8Array(width * 4)
  const column = new Uint8Array(height * 4)
  let left = width
  let right = width
  let top = height
  let bottom = height
  for (const share of lines) {
    context.readPixels(x, y + Math.floor(height * share), width, 1, context.RGBA, context.UNSIGNED_BYTE, row)
    left = Math.min(left, blackRun(row, width, 'start'))
    right = Math.min(right, blackRun(row, width, 'end'))
    context.readPixels(x + Math.floor(width * share), y, 1, height, context.RGBA, context.UNSIGNED_BYTE, column)
    // Read from the bottom up
    bottom = Math.min(bottom, blackRun(column, height, 'start'))
    top = Math.min(top, blackRun(column, height, 'end'))
  }
  // A line black all the way across: the console's picture isn't up yet
  if (left === width || bottom === height) {
    return
  }
  return {
    bottom: edgeShare(bottom, height),
    left: edgeShare(left, width),
    right: edgeShare(right, width),
    top: edgeShare(top, height),
  }
}

/**
 * The black at the edges of the picture in `area` of `canvas`, from the next frame drawn: read once the frame is
 * finished and before it's shown. Nothing while the frame is black across, the console's picture not up yet, or if no
 * frame comes within a second
 */
export function measurePictureEdges(canvas: HTMLCanvasElement, area: PictureArea) {
  return new Promise<PictureEdges | undefined>((resolve) => {
    let scheduled = false
    const stop = watchDraws(canvas, (context) => {
      if (scheduled || context.getParameter(context.FRAMEBUFFER_BINDING) !== null) {
        return
      }
      scheduled = true
      // After the emulator's frame, which is all drawn by the time the browser runs what's queued after it
      queueMicrotask(() => {
        stop()
        clearTimeout(giveUp)
        try {
          resolve(read(context, area))
        } catch {
          resolve(undefined)
        }
      })
    })
    const giveUp = setTimeout(() => {
      stop()
      resolve(undefined)
    }, 1000)
  })
}

/** `area` with `edges` trimmed from it */
export function trimPicture(area: PictureArea, edges: PictureEdges): PictureArea {
  const across = 1 - edges.left - edges.right
  const down = 1 - edges.top - edges.bottom
  return {
    aspect: (area.aspect * across) / down,
    height: area.height * down,
    left: area.left + area.width * edges.left,
    top: area.top + area.height * edges.top,
    width: area.width * across,
  }
}
