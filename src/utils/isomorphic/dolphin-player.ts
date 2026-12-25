import { dolphinPlayer } from '../../consoles/assets.ts'

// The Dolphin web player: the GameCube's and Wii's emulator, a page of its own rather than a RetroArch core. Its build's
// files ship with the app in src/assets/cores/dolphin_player.zip, and are served from one folder named after the zip's
// fingerprint, so a browser keeps them for good and picks up a new build at its new address. The page is shown in a
// frame of the game's page and driven by messages (see emulator/dolphin/)

/** The files of the player's build, as scripts/cores/pack-dolphin.ts packs them */
export const dolphinPlayerFiles = [
  'index.html',
  'main.js',
  'embed.js',
  'slowlog.js',
  'dolphin-embed.js',
  'audio-worklet.js',
  'jit-warmup-worker.js',
  'dolphin-emu-nogui.js',
  'dolphin-emu-nogui.wasm',
  'dolphin-emu-nogui.data',
] as const

/** The folder the player is served from, on the app's own origin */
export const dolphinPlayerFolder = `/dolphin/${dolphinPlayer.sha256.slice(0, 16)}/`

/**
 * The player's page in a frame, taking commands only from `host`, the page that shows it: no other site that framed
 * it could drive it
 */
export function getDolphinPlayerUrl(host: string) {
  const url = new URL(`${dolphinPlayerFolder}index.html`, host)
  url.search = new URLSearchParams([
    ['embed', ''],
    ['host', host],
  ]).toString()
  return url.href
}

/**
 * What the frame is allowed: controllers, sound without a click in the frame first, fullscreen, and being cross-origin
 * isolated, for the player's threads
 */
export const dolphinFrameAllow = 'gamepad; autoplay; fullscreen; cross-origin-isolated'

/**
 * The headers the player's files are sent with: isolated, as its threads need, as are the game's pages that show it;
 * and its page only in a frame of the app's own
 */
export function getDolphinPlayerHeaders(file: string) {
  return {
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...(file.endsWith('.html') ? { 'Content-Security-Policy': "frame-ancestors 'self'" } : {}),
  }
}

const contentTypes: Record<string, string> = {
  '.data': 'application/octet-stream',
  '.html': 'text/html; charset=UTF-8',
  '.js': 'text/javascript; charset=UTF-8',
  '.wasm': 'application/wasm',
}

export function getDolphinPlayerContentType(file: string) {
  return contentTypes[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream'
}
