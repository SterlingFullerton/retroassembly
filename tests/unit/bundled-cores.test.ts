import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { it } from 'node:test'

const coresDir = path.join('src', 'assets', 'cores')

// The emulators built for this fork are committed as zips: each is listed with its fingerprint, so a rebuilt one is
// changed on purpose, with its line in SHA256SUMS, and never by accident
await it('has each bundled emulator zip listed in SHA256SUMS with its fingerprint', async () => {
  const sums = await readFile(path.join(coresDir, 'SHA256SUMS'), 'utf8')
  const listed = Object.fromEntries(
    sums
      .trim()
      .split('\n')
      .map((line) => line.split(/\s+\*?/u).toReversed()),
  )
  const files = await readdir(coresDir)
  const zips = files.filter((file) => file.endsWith('.zip')).toSorted()
  assert.deepEqual(Object.keys(listed).toSorted(), zips)
  for (const zip of zips) {
    const content = await readFile(path.join(coresDir, zip))
    assert.equal(createHash('sha256').update(content).digest('hex'), listed[zip], zip)
  }
})

// The game service builds melonDS from source for the server, from a copy of the browser's patch at the browser's
// commit, so a game behaves alike in both: same buttons, same firmware
await it("builds the server's melonDS from the browser's patch, at the browser's commit", async () => {
  const browserPatch = await readFile(path.join(coresDir, 'melonds_libretro.patch'))
  const serverPatch = await readFile(path.join('nas-games', 'patches', 'melonds.patch'))
  assert.ok(
    browserPatch.equals(serverPatch),
    'nas-games/patches/melonds.patch differs from src/assets/cores/melonds_libretro.patch',
  )
  const readme = await readFile(path.join(coresDir, 'readme.md'), 'utf8')
  const dockerfile = await readFile(path.join('nas-games', 'Dockerfile'), 'utf8')
  const readmeCommit = /libretro\/melonDS\)\s+(?<commit>[0-9a-f]{7,40})\b/u.exec(readme)?.groups?.commit
  const dockerfileCommit = /git checkout (?<commit>[0-9a-f]{40})\b[^\n]*melonds\.patch/u.exec(dockerfile)?.groups
    ?.commit
  assert.ok(readmeCommit, "melonDS's commit not found in src/assets/cores/readme.md")
  assert.ok(dockerfileCommit, "melonDS's commit not found in nas-games/Dockerfile")
  assert.ok(dockerfileCommit.startsWith(readmeCommit), `${dockerfileCommit} is not ${readmeCommit}`)
})

// melonDS DS is built for the server from a copy of the browser's patch too, so linked consoles behave alike wherever
// they run. The patch is what keeps a DS from hearing what was sent before its wireless was on or while it wasn't
// listening. The queue itself can only be tested against melonDS DS's source, which isn't here
await it("builds the server's melonDS DS from the browser's patch, which drops packets a DS would have missed", async () => {
  const browserPatch = await readFile(path.join(coresDir, 'melondsds_libretro.patch'))
  const serverPatch = await readFile(path.join('nas-games', 'patches', 'melondsds.patch'))
  assert.ok(
    browserPatch.equals(serverPatch),
    'nas-games/patches/melondsds.patch differs from src/assets/cores/melondsds_libretro.patch',
  )
  const patch = browserPatch.toString('utf8')
  assert.match(patch, /\+\s+MelonDsDs::Core\.MpBegin\(\);/u, "wireless turning on doesn't clear the queues")
  assert.match(patch, /\+constexpr auto PACKET_STALE = /u, 'old packets are kept')
})

// The scripts that build these emulators (scripts/cores) patch their sources with the patches kept beside the zips, by
// name: one renamed or removed there would only be missed at the next build
await it('has every patch the build scripts name, and names every patch there is', async () => {
  const scriptsDir = path.join('scripts', 'cores')
  const scripts = await readdir(scriptsDir)
  const sources = await Promise.all(scripts.map((script) => readFile(path.join(scriptsDir, script), 'utf8')))
  const named = new Set(sources.flatMap((source) => source.match(/[\w.]+\.patch\b/gu) ?? []))
  const files = await readdir(coresDir)
  const patches = files.filter((file) => file.endsWith('.patch')).toSorted()
  assert.deepEqual([...named].toSorted(), patches)
})

// The server's melonDS DS and the pinned sources it's built from are the browser's too
await it("builds the browser's melonDS DS from the commits the server's is built from", async () => {
  const script = await readFile(path.join('scripts', 'cores', 'build-melondsds.sh'), 'utf8')
  const dockerfile = await readFile(path.join('nas-games', 'Dockerfile'), 'utf8')
  const pins = script.match(/\b[0-9a-f]{40}\b/gu) ?? []
  assert.equal(pins.length, 12)
  for (const pin of pins) {
    assert.ok(dockerfile.includes(pin), `nas-games/Dockerfile doesn't build from ${pin}`)
  }
})
