import { dolphinFrameAllow, getDolphinPlayerUrl } from '../../utils/isomorphic/dolphin-player.ts'
import type { DolphinSaveFile, DolphinStartOptions } from './dolphin-embed.js'

// What a GameCube or Wii game is started with in the Dolphin web player, and the frame it's played in

/**
 * The name the player keeps the game's file under in its storage: the file's id, which no other game has, and the
 * extension Dolphin tells the kind of disc image by. The player takes a plain name of up to 200 characters
 */
export function getDolphinGameName(fileId: string, fileName: string) {
  const dot = fileName.lastIndexOf('.')
  const extension =
    dot > 0
      ? fileName
          .slice(dot)
          .toLowerCase()
          .replaceAll(/[^\w.]/gu, '')
      : ''
  const id = fileId.replaceAll(/[^\w.-]/gu, '_')
  return `${id.slice(0, 200 - extension.length)}${extension}`
}

/** The volume the player is given, from 0 to 100: none when muted */
export function getDolphinVolume({ level, muted }: { level: number; muted: boolean }) {
  return muted ? 0 : Math.round(Math.min(100, Math.max(0, level)))
}

export function getDolphinStartOptions({
  fileId,
  fileName,
  gameUrl,
  saves,
  state,
  volume,
}: {
  fileId: string
  fileName: string
  /** The game's file on this server, which the player fetches itself the first time it's played on this browser */
  gameUrl: string
  /** The game's own save, as the player gave it last time */
  saves?: DolphinSaveFile[]
  /** A save state to continue from */
  state?: Uint8Array
  volume: { level: number; muted: boolean }
}): DolphinStartOptions {
  return {
    game: { name: getDolphinGameName(fileId, fileName), url: gameUrl },
    ...(saves && saves.length > 0 ? { saves } : {}),
    settings: { speedLimit: true, volume: getDolphinVolume(volume) },
    ...(state ? { state: new Uint8Array(state).buffer } : {}),
  }
}

/** The attributes of the player's frame, on the page at `origin` */
export function getDolphinFrameAttributes(origin: string) {
  return {
    allow: dolphinFrameAllow,
    allowfullscreen: '',
    'data-testid': 'dolphin-player',
    src: getDolphinPlayerUrl(origin),
    title: 'Dolphin',
  }
}

/**
 * The player's frame, over the whole page and out of sight until the game runs: the player loads, and fetches the
 * game, while Start shows how far it's got
 */
export function createDolphinFrame(document: Document) {
  const frame = document.createElement('iframe')
  for (const [name, value] of Object.entries(getDolphinFrameAttributes(document.location.origin))) {
    frame.setAttribute(name, value)
  }
  Object.assign(frame.style, {
    background: 'black',
    border: '0',
    height: '100%',
    inset: '0',
    opacity: '0',
    pointerEvents: 'none',
    position: 'fixed',
    width: '100%',
    zIndex: '2',
  })
  document.body.append(frame)
  return frame
}

/** Shows the frame, once its game runs */
export function showDolphinFrame(frame: HTMLIFrameElement) {
  frame.style.opacity = '1'
  frame.style.pointerEvents = 'auto'
  frame.focus()
}
