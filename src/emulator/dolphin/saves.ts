import { type SaveFiles, unzipSaveFiles, zipSaveFiles } from '../save-folder.ts'
import type { DolphinSaveFile } from './dolphin-embed.js'

// A GameCube or Wii game's own save, as the Dolphin web player gives it (getSaves): its files on the memory card in slot
// A, or every file of a Wii title's data, by their paths in Dolphin's User folder. They're kept as the game's save in
// one zip, as a PSP game's folder of saves is (see save-folder.ts), the same bytes for the same files, so a save that
// hasn't changed isn't uploaded again; and given back to the player as files when the game next starts

/** Whether the player would write `path`: a Wii title's data or a GameCube memory card's folder, as it checks itself */
export function isDolphinSavePath(path: string) {
  const parts = path.split('/')
  return (
    parts.length >= 2 &&
    parts.every((part) => part && part !== '.' && part !== '..') &&
    ((parts[0] === 'Wii' && parts[1] === 'title') || parts[0] === 'GC')
  )
}

/** The game's save files as one zip, or nothing when it has none */
export function packDolphinSaves(files: readonly DolphinSaveFile[]) {
  const own: SaveFiles = files
    .filter(({ path }) => isDolphinSavePath(path))
    .map(({ data, path }) => [path, new Uint8Array(data)])
  return own.length > 0 ? zipSaveFiles(own) : undefined
}

/** A kept save's files, for the player's start, each in a buffer of its own that can be handed over to it */
export async function unpackDolphinSaves(zip: Uint8Array): Promise<DolphinSaveFile[]> {
  const files = await unzipSaveFiles(zip, '')
  return files
    .filter(([path]) => isDolphinSavePath(path))
    .map(([path, content]) => ({ data: new Uint8Array(content).buffer, path }))
}
