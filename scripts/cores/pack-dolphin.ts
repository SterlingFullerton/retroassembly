// Packs the Dolphin web player, as its build leaves it, into src/assets/cores/dolphin_player.zip and writes the zip's
// fingerprint in SHA256SUMS. The player isn't a RetroArch core: it's a page of its own, which the app serves from a
// folder and shows in a frame (see src/emulator/dolphin/ and src/assets/cores/readme.md).
//
//   node scripts/cores/pack-dolphin.ts <the build's Binaries folder>
//
// The same files always make the same zip: in a fixed order, with one fixed date. Then set dolphinPlayer in
// src/consoles/assets.ts to the fingerprint and commit it prints, which a unit test checks
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { dolphinPlayerFiles } from '../../src/utils/isomorphic/dolphin-player.ts'

const folder = process.argv[2]
if (!folder) {
  console.error('usage: node scripts/cores/pack-dolphin.ts <the build of the Dolphin web player>')
  process.exit(1)
}

const cores = path.join('src', 'assets', 'cores')
const zipName = 'dolphin_player.zip'

const writer = new Uint8ArrayWriter()
const zip = new ZipWriter(writer, { extendedTimestamp: false, lastModDate: new Date(Date.UTC(2000, 0, 1)), level: 9 })
for (const file of dolphinPlayerFiles) {
  await zip.add(file, new Uint8ArrayReader(await readFile(path.join(folder, file))))
}
const bytes = await zip.close()
await writeFile(path.join(cores, zipName), bytes)

const sum = createHash('sha256').update(bytes).digest('hex')
const sumsFile = path.join(cores, 'SHA256SUMS')
const sums = await readFile(sumsFile, 'utf8')
const lines = sums
  .trim()
  .split('\n')
  .filter((line) => !line.endsWith(`  ${zipName}`))
lines.push(`${sum}  ${zipName}`)
lines.sort((a, b) => {
  const [nameA, nameB] = [a.split(/\s+/u)[1], b.split(/\s+/u)[1]]
  if (nameA === nameB) {
    return 0
  }
  return nameA < nameB ? -1 : 1
})
await writeFile(sumsFile, `${lines.join('\n')}\n`)

let commit = 'unknown'
try {
  commit = execFileSync('git', ['-C', folder, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
} catch {}
console.info(`${zipName}: ${sum}\nbuilt from ${commit}`)
