import type { Nostalgist } from 'nostalgist'
import { saveStateImmediately, takeState } from './adapter.ts'
import { type PictureArea, watchGamePicture } from './game-picture.ts'

/** A snapshot of the game, and a picture of the screen to show it by */
export interface CapturedState {
  state: Blob
  thumbnail: Blob
}

// How far down the room left over RetroArch puts the picture: near the top, clear of a phone's on-screen controls
// (video_viewport_bias_y, see retroarch-defaults.ts)
const pictureDown = 0.1
// How long the game's next frame is waited for, to see where it draws its picture
const pictureWithin = 250
// Where each game's picture was last seen on its canvas, for a snapshot taken while it's paused and draws none
const lastSeen = new WeakMap<HTMLCanvasElement, PictureArea>()

/**
 * The part of a canvas to take as a snapshot's picture, in its pixels: the game's picture where that's known (`area`),
 * and otherwise a part of `resolution`'s shape where RetroArch puts a picture of that shape, across the middle and
 * near the top. On a phone held upright the picture is the top of a tall canvas, not its middle
 */
export function getThumbnailCrop(
  { height, width }: { height: number; width: number },
  resolution: { height: number; width: number },
  area?: PictureArea,
) {
  // An area taller than it's wide is no game's picture: the whole of a phone's canvas, say
  if (area && area.aspect >= 1) {
    return {
      sh: Math.max(1, Math.round(area.height * height)),
      sw: Math.max(1, Math.round(area.width * width)),
      sx: Math.round(area.left * width),
      sy: Math.round(area.top * height),
    }
  }
  const shape = resolution.width / resolution.height
  if (width / height > shape) {
    const sw = Math.round(height * shape)
    return { sh: height, sw, sx: Math.round((width - sw) / 2), sy: 0 }
  }
  const sh = Math.round(width / shape)
  return { sh, sw: width, sx: 0, sy: Math.round((height - sh) * pictureDown) }
}

/** Where the game draws its picture on `canvas`, by its next frame; where it last did, when it draws none soon */
function findPicture(canvas: HTMLCanvasElement) {
  return new Promise<PictureArea | undefined>((resolve) => {
    const timer = setTimeout(() => done(lastSeen.get(canvas)), pictureWithin)
    const stop = watchGamePicture(canvas, (area) => {
      lastSeen.set(canvas, area)
      done(area)
    })
    function done(area: PictureArea | undefined) {
      clearTimeout(timer)
      stop()
      resolve(area)
    }
  })
}

/**
 * A picture of the game from its canvas, for emulators whose own screenshots aren't usable: the game's picture alone,
 * or failing that a part of `resolution`'s shape where it should be
 */
export async function captureCanvasThumbnail(emulator: Nostalgist, resolution: { height: number; width: number }) {
  const source = emulator.getCanvas()
  const area = await findPicture(source)
  const { sh, sw, sx, sy } = getThumbnailCrop(source, resolution, area)
  const target = document.createElement('canvas')
  target.width = sw
  target.height = sh
  const context = target.getContext('2d')
  return await new Promise<Blob>((resolve) => {
    requestAnimationFrame(() => {
      context?.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh)
      target.toBlob((blob) => {
        if (blob) {
          resolve(blob)
        }
      })
    })
  })
}

interface CaptureOptions {
  /** Take the thumbnail from the canvas, for an emulator whose own screenshots aren't usable */
  canvasThumbnail?: boolean
  /** Finish before returning, for a page about to be hidden; falls back to a normal save where that isn't possible */
  immediate?: boolean
}

/** Takes a snapshot of the running game: the one way manual saves, autosaves and saves on hide are made */
export async function captureState(emulator: Nostalgist, { canvasThumbnail, immediate }: CaptureOptions = {}) {
  let captured: CapturedState | undefined
  if (immediate) {
    try {
      captured = saveStateImmediately(emulator)
    } catch {}
  }
  if (!captured) {
    captured = await takeState(emulator)
  }
  if (canvasThumbnail) {
    captured.thumbnail = await captureCanvasThumbnail(emulator, { height: 3, width: 4 })
  }
  return captured
}

/** A snapshot from a file the player loads, with a picture of the screen now */
export async function captureThumbnail(emulator: Nostalgist) {
  return await emulator.screenshot()
}
