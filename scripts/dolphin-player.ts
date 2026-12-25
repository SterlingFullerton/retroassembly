// Reads the Dolphin web player's files from src/assets/cores/dolphin_player.zip, for the dev server to serve and the
// build to write out (see vite.config.ts). The zip must be the one src/consoles/assets.ts names: its fingerprint is the
// folder the app loads the player from
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js'
import { dolphinPlayer } from '../src/consoles/assets.ts'
import { dolphinPlayerFiles } from '../src/utils/isomorphic/dolphin-player.ts'

export const dolphinPlayerZip = path.join('src', 'assets', 'cores', 'dolphin_player.zip')

export async function readDolphinPlayer() {
  const bytes = new Uint8Array(await readFile(dolphinPlayerZip))
  const sum = createHash('sha256').update(bytes).digest('hex')
  if (sum !== dolphinPlayer.sha256) {
    throw new Error(`${dolphinPlayerZip} is ${sum}, not the ${dolphinPlayer.sha256} src/consoles/assets.ts names`)
  }
  const reader = new ZipReader(new Uint8ArrayReader(bytes))
  const files = new Map<string, Uint8Array>()
  for (const entry of await reader.getEntries()) {
    if (!entry.directory && entry.getData) {
      files.set(entry.filename, await entry.getData(new Uint8ArrayWriter()))
    }
  }
  await reader.close()
  const missing = dolphinPlayerFiles.filter((file) => !files.has(file))
  if (missing.length > 0) {
    throw new Error(`${dolphinPlayerZip} lacks ${missing.join(', ')}`)
  }
  return files
}
