import type { CSSProperties } from 'react'

// How a game joined from another player's screen looks on this one. The host sends a clean picture (their shader is off
// while anyone's joined: a shader's fine lines, scaled to send, turn to stripes), and each guest lays their own look
// over it here: lines drawn one to each of the game's own lines, so they match the game whatever the screen's size

/** A look a guest can pick: none, a TV's lines, a TV's lines and glow, or a handheld's grid */
export type GuestLook = 'crt' | 'lcd' | 'off' | 'scanlines'

/** The looks, in the order they're offered */
export const guestLooks: GuestLook[] = ['off', 'scanlines', 'crt', 'lcd']

// The game's own picture, in its pixels: how wide, and how many lines, by console. Most draw a common size; a game that
// draws another is off by a little, which lines this fine don't show
const pictureSizes: Record<string, [number, number]> = {
  atari2600: [160, 210],
  atarilynx: [160, 102],
  famicom: [256, 240],
  fds: [256, 240],
  gameandwatch: [256, 192],
  gamegear: [160, 144],
  gb: [160, 144],
  gba: [240, 160],
  gbc: [160, 144],
  // Both screens, one over the other
  nds: [256, 384],
  nes: [256, 240],
  ngp: [160, 152],
  ngpc: [160, 152],
  psp: [480, 272],
  sfc: [256, 224],
  'sg-1000': [256, 192],
  sms: [256, 192],
  snes: [256, 224],
  vb: [384, 224],
  wonderswan: [224, 144],
  wonderswancolor: [224, 144],
}
const commonSize: [number, number] = [320, 240]

/** The game's picture size in its own pixels, for `platform` */
export function pictureSize(platform: string | undefined) {
  const [width, height] = (platform && pictureSizes[platform]) || commonSize
  return { height, width }
}

/**
 * Whether a picture `height` lines high is the game's own picture at its own size, or near it, as a linked DS console
 * sends it: it's then scaled up on this screen, and shown with sharp pixels, as the game is on the host's, rather than
 * smoothed into a blur. A picture sent larger is already scaled, and smoothing it is kinder than uneven pixels
 */
export function isOwnSize(height: number, platform: string | undefined) {
  return height > 0 && height <= pictureSize(platform).height * 1.25
}

/** Whether `value` is a look */
export function isGuestLook(value: unknown): value is GuestLook {
  return guestLooks.includes(value as GuestLook)
}

/**
 * The style of a layer over the game's picture, filling it exactly, that gives it `look`; none for no look. Each
 * pattern repeats once per game line (and, for a grid, per game pixel across), sized as a share of the layer
 */
export function guestLookStyle(look: GuestLook, platform: string | undefined): CSSProperties | undefined {
  const { height, width } = pictureSize(platform)
  const line = `100% ${100 / height}%`
  const column = `${100 / width}% 100%`
  switch (look) {
    case 'scanlines':
      return {
        backgroundImage: 'linear-gradient(to bottom, transparent 50%, rgb(0 0 0 / 0.4) 50%)',
        backgroundSize: line,
      }
    case 'crt':
      return {
        backgroundImage: [
          'radial-gradient(ellipse at center, transparent 60%, rgb(0 0 0 / 0.35) 100%)',
          'linear-gradient(to bottom, transparent 45%, rgb(0 0 0 / 0.5) 50%, transparent 95%)',
          'linear-gradient(to right, rgb(255 0 0 / 0.07) 33%, rgb(0 255 0 / 0.07) 33% 66%, rgb(0 0 255 / 0.07) 66%)',
        ].join(', '),
        backgroundSize: `100% 100%, ${line}, ${100 / (width * 2)}% 100%`,
      }
    case 'lcd':
      return {
        backgroundImage: [
          'linear-gradient(to bottom, transparent 80%, rgb(0 0 0 / 0.3) 80%)',
          'linear-gradient(to right, transparent 80%, rgb(0 0 0 / 0.3) 80%)',
        ].join(', '),
        backgroundSize: `${line}, ${column}`,
      }
    default:
      return undefined
  }
}
