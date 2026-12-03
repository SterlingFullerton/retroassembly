// The N64 emulator's list of the shaders a game has used (GLideN64's "keys" file), kept in this browser for the next
// time the game is played. Each shader is compiled the first time it's drawn, which stalls that frame for a tenth of
// a second or more, and a browser keeps no compiled shaders the emulator can ask for. Given its list back at the start,
// the emulator compiles them all before the game runs (see mupen64plus_next_libretro.patch), so the game doesn't stall
// in play. The list is a few kilobytes of text per game, and only says which shaders, so it's kept per device

/** A file of the list, by its path in the emulator's files, and its text */
export interface ShaderListFile {
  path: string
  text: string
}

const prefix = 'retroassembly-shaders:'

/** The list kept for a game, by its file */
export function loadShaderList(game: string): ShaderListFile[] {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(prefix + game) ?? '[]')
    return Array.isArray(kept)
      ? kept.filter(
          (file): file is ShaderListFile =>
            typeof file?.path === 'string' && typeof file?.text === 'string' && file.path.endsWith('.keys'),
        )
      : []
  } catch {
    return []
  }
}

/** Keeps a game's list, replacing the one kept before. Where the browser has no room, it's simply not kept */
export function keepShaderList(game: string, files: ShaderListFile[]) {
  if (files.length === 0) {
    return
  }
  try {
    globalThis.localStorage?.setItem(prefix + game, JSON.stringify(files))
  } catch {}
}
