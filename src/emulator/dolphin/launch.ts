import { dolphinFrameAllow, getDolphinPlayerUrl } from '../../utils/isomorphic/dolphin-player.ts'
import type { DolphinSaveFile, DolphinStartOptions } from './dolphin-embed.js'

// What a GameCube or Wii game is started with in the Dolphin web player, and the frame it's played in

// The longest name the player keeps a game under
const longestName = 200

/**
 * The name the player keeps the game's file under in its storage: the game's file name, so its list of stored games
 * reads as games, then the file's id, which no other game has, and the extension Dolphin tells the kind of disc image
 * by: `Super Mario Sunshine (USA) ~4fA9x.rvz`. The player takes a name of up to 200 characters without slashes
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
  const id = fileId.replaceAll(/[^\w.-]/gu, '_').slice(0, 64)
  const room = longestName - id.length - extension.length - 2
  const title = (dot > 0 ? fileName.slice(0, dot) : fileName)
    .replaceAll(/[\p{Cc}/\\~]/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, Math.max(0, room))
    .trim()
  return title ? `${title} ~${id}${extension}` : `${id}${extension}`
}

/** A name getDolphinGameName gave: the game's title and its file's id, or nothing for a name of another kind */
export function parseDolphinGameName(name: string) {
  const match = /^(?:(?<title>.*) ~)?(?<id>[\w.-]+?)(?<extension>\.[a-z\d]+)?$/u.exec(name)
  if (!match?.groups) {
    return
  }
  const { id, title } = match.groups
  return { fileId: id, title: title ?? id }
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
  wiimoteExtension,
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
  /** What's plugged into a Wii game's Wii Remote; nothing said for a GameCube game */
  wiimoteExtension?: 'none' | 'nunchuk'
}): DolphinStartOptions {
  return {
    game: { name: getDolphinGameName(fileId, fileName), url: gameUrl },
    ...(saves && saves.length > 0 ? { saves } : {}),
    settings: {
      speedLimit: true,
      volume: getDolphinVolume(volume),
      ...(wiimoteExtension ? { wiimoteExtension } : {}),
    },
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
 * game, while Start shows how far it's got. As wide as the window, over the room the page keeps for its scroll bar
 * (scrollbar-gutter), where the page's red would show beside the game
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
    width: '100vw',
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
