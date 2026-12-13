import { watchDraws } from './draw-watch.ts'
import type { PictureArea } from './game-picture.ts'
import { watchThreadPicture } from './thread-picture.ts'

// The game's picture alone, copied off its canvas each time the emulator draws, for sending to a guest. The canvas
// fills the host's window, with black around the picture, and on a phone it's tall, with room for the on-screen
// controls: sending all of it had a phone encode twice the picture there was. The copy is the picture, no taller than a
// guest needs, and is sent once per frame the game draws.
//
// A 3D canvas's picture is only there to copy until the browser shows it, so the copy is taken straight after the
// emulator's drawing, before anything else runs

/** Where the copy is taken from, in the canvas's pixels, and the size it's made */
export interface CopySize {
  /** Made a whole number of times larger, each pixel a square block, rather than smoothed */
  blocky: boolean
  height: number
  sourceHeight: number
  sourceLeft: number
  sourceTop: number
  sourceWidth: number
  width: number
}

function even(value: number) {
  // Video encoders work in pairs of pixels, and some refuse an odd size
  return Math.max(2, 2 * Math.round(value / 2))
}

/**
 * The part of `canvas` to copy, the picture in `area` or all of it while that isn't known, and the size to copy it at:
 * as it is, `tallest` lines high when it's taller, or when it's shorter than `shortest` the fewest whole times larger
 * that make it as tall. A small picture sent as it is looked blurred, the guest's browser smoothing it to fill their
 * screen, and Firefox sends one as small as a DS console's (256 by 384) at no more than 500 kilobits a second, which
 * left it blocky; twice the size, it sends up to 2,500
 */
export function getCopySize(
  area: PictureArea | undefined,
  canvas: { height: number; width: number },
  { shortest = 0, tallest }: { shortest?: number; tallest: number },
): CopySize {
  const { height: canvasHeight, width: canvasWidth } = canvas
  const sourceLeft = Math.round((area?.left ?? 0) * canvasWidth)
  const sourceTop = Math.round((area?.top ?? 0) * canvasHeight)
  const sourceWidth = Math.max(1, Math.round((area?.width ?? 1) * canvasWidth))
  const sourceHeight = Math.max(1, Math.round((area?.height ?? 1) * canvasHeight))
  const times = sourceHeight < shortest ? Math.ceil(shortest / sourceHeight) : 1
  const scale = sourceHeight > tallest ? tallest / sourceHeight : times
  return {
    blocky: times > 1,
    height: even(sourceHeight * scale),
    sourceHeight,
    sourceLeft,
    sourceTop,
    sourceWidth,
    width: even(sourceWidth * scale),
  }
}

interface CapturedTrack extends MediaStreamTrack {
  requestFrame?: () => void
}

/** What a copy is taken from: the game's canvas, or a frame of it handed over by the thread that drew it */
type PictureSource = HTMLCanvasElement | ImageBitmap

/**
 * Copies the pictures `start` hands to the function it's given, until the function it returns is called. `stream` has
 * the copy as its picture; `setArea()` says where the picture is in what's handed over, as it becomes known or moves.
 * `copies` counts the copies made
 */
// The most frames a second a friend is sent, a little over a game's 60 so none of those is lost, and how many may come
// at once: frames arrive unevenly, two or three together at times. A paused emulator on a thread of its own draws its
// still picture as fast as it can, and its every drawing reached the friend: 480 frames a second, at 7 Mbit/s, more than
// twice the game's own, from a host whose upload may not have it to spare
const mostEachSecond = 62
const mostAtOnce = 3

/** Says, for each frame as it comes, whether it's sent: no more than mostEachSecond, over any second */
export function createFrameAllowance(now: number) {
  let left = mostAtOnce
  let at = now
  return (time: number) => {
    left = Math.min(mostAtOnce, left + (Math.max(0, time - at) * mostEachSecond) / 1000)
    at = time
    if (left < 1) {
      return false
    }
    left -= 1
    return true
  }
}

function copyPictures(
  { shortest, tallest }: { shortest: number; tallest: number },
  size: { height: number; width: number },
  start: (take: (source: PictureSource) => void) => () => void,
) {
  const copy = document.createElement('canvas')
  copy.width = size.width
  copy.height = size.height
  const context = copy.getContext('2d', { alpha: false })
  // Asked for a frame each copy, where the browser can, so each frame of the game is sent once, and only then
  const stream = copy.captureStream(0)
  const [track] = stream.getVideoTracks() as CapturedTrack[]
  const exact = typeof track?.requestFrame === 'function'
  if (!exact) {
    for (const old of stream.getTracks()) {
      old.stop()
    }
  }
  // Otherwise a frame each time the copy changes, which is each copy. Not at a rate: Firefox, which can't be asked,
  // sends fewer than it's told to (about 40 a second for 60), and as many as there are changes when told none
  const sent = exact ? stream : copy.captureStream()

  let area: PictureArea | undefined
  let copies = 0
  let stopped = false
  const allowed = createFrameAllowance(performance.now())

  function take(source: PictureSource) {
    if (stopped || !context || !allowed(performance.now())) {
      return
    }
    const copySize = getCopySize(area, source, { shortest, tallest })
    if (copy.width !== copySize.width || copy.height !== copySize.height) {
      copy.width = copySize.width
      copy.height = copySize.height
    }
    // Set each time: a canvas resized forgets it
    context.imageSmoothingEnabled = !copySize.blocky
    try {
      context.drawImage(
        source,
        copySize.sourceLeft,
        copySize.sourceTop,
        copySize.sourceWidth,
        copySize.sourceHeight,
        0,
        0,
        copySize.width,
        copySize.height,
      )
    } catch {
      return
    }
    copies += 1
    if (exact) {
      track?.requestFrame?.()
    }
  }

  const stopTaking = start(take)

  return {
    get copies() {
      return copies
    },
    setArea(found: PictureArea) {
      area = found
    },
    stop() {
      stopped = true
      stopTaking()
      for (const each of [...stream.getTracks(), ...sent.getTracks()]) {
        each.stop()
      }
    },
    stream: sent,
  }
}

/**
 * Starts copying the game on `canvas`, each time the emulator draws on it. `copies` staying at none means the emulator
 * draws somewhere this can't see
 */
export function copyGamePicture(canvas: HTMLCanvasElement, sizes: { shortest: number; tallest: number }) {
  return copyPictures(sizes, canvas, (take) => {
    let pending = false
    return watchDraws(canvas, () => {
      // Taken once the emulator's done drawing this frame: after its code has run, before the browser shows the picture
      if (!pending) {
        pending = true
        queueMicrotask(() => {
          pending = false
          take(canvas)
        })
      }
    })
  })
}

/**
 * Starts copying the game an emulator draws on a thread of its own, whose canvas is that thread's: a copy taken off it
 * from here has the browser wait for the thread to hand the picture over (Firefox stops this thread for it every time,
 * and a linked console's thread is itself waiting for this one's packets). The thread hands over each frame it has
 * drawn instead (see thread-picture.ts), and those are copied
 */
export function copyThreadPicture(canvas: HTMLCanvasElement, sizes: { shortest: number; tallest: number }) {
  return copyPictures(sizes, canvas, (take) =>
    watchThreadPicture((frame) => {
      take(frame)
      frame.close()
    }),
  )
}
