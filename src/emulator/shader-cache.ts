// The emulator's own record of the shaders a game has used, kept in this browser for the next time the game is played:
// the N64's (GLideN64's list of shader keys) and the PSP's (PPSSPP's shader cache). Each shader is compiled the first
// time it's drawn, which stalls that frame for a tenth of a second or more, and a browser keeps no compiled shaders an
// emulator can ask for. Given its record back at the start, the emulator compiles them all before the game runs, so the
// game doesn't stall for them in play. A record only says which shaders, a few kilobytes, so it's kept per device

/** A file of the record, by its path in the emulator's files, and its content */
export interface ShaderCacheFile {
  content: Uint8Array
  path: string
}

const prefix = 'retroassembly-shaders:'

// Kept as base64; a list kept as text, as the N64's were at first, is read as such
interface Kept {
  base64?: string
  path: string
  text?: string
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x80_00) {
    binary += String.fromCodePoint(...bytes.subarray(index, index + 0x80_00))
  }
  return btoa(binary)
}

function fromBase64(base64: string) {
  return Uint8Array.from(atob(base64), (character) => character.codePointAt(0) ?? 0)
}

/** The record kept for a game, by its file */
export function loadShaderCache(game: string): ShaderCacheFile[] {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(prefix + game) ?? '[]')
    if (!Array.isArray(kept)) {
      return []
    }
    return kept.flatMap((file: Kept) => {
      if (typeof file?.path !== 'string') {
        return []
      }
      if (typeof file.base64 === 'string') {
        return [{ content: fromBase64(file.base64), path: file.path }]
      }
      return typeof file.text === 'string' ? [{ content: new TextEncoder().encode(file.text), path: file.path }] : []
    })
  } catch {
    return []
  }
}

/** Keeps a game's record, replacing the one kept before. Where the browser has no room, it's simply not kept */
export function keepShaderCache(game: string, files: ShaderCacheFile[]) {
  if (files.length === 0) {
    return
  }
  try {
    const kept: Kept[] = files.map(({ content, path }) => ({ base64: toBase64(content), path }))
    globalThis.localStorage?.setItem(prefix + game, JSON.stringify(kept))
  } catch {}
}
