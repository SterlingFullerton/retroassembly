import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { it } from 'node:test'

// Every code the app server or the game service gives a failure with (failure.Coded, api.Code…) has words in the
// player's language in the browser, so a new one can't reach a player as general words by being forgotten here
const notShown = new Set([
  // Said in general words on purpose: a request the browser shouldn't have made
  'server_bad_request',
  // The app's own business with the service, never a player's
  'server_save_given',
])

async function goFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true })
  const found = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(folder, entry.name)
      if (entry.isDirectory()) {
        return entry.name === 'oidctest' ? [] : await goFiles(full)
      }
      return entry.name.endsWith('.go') && !entry.name.endsWith('_test.go') ? [full] : []
    }),
  )
  return found.flat()
}

await it('has words for every code a game on the server fails with', async () => {
  const files = [...(await goFiles(path.join('server', 'internal'))), ...(await goFiles(path.join('nas-games', 'api')))]
  const codes = new Set<string>()
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    for (const { groups } of source.matchAll(/"(?<code>server_[a-z_]+)"/gu)) {
      codes.add(groups?.code ?? '')
    }
  }
  const browser = await readFile(path.join('src', 'emulator', 'nas-games.ts'), 'utf8')
  const missing = [...codes].filter((code) => !notShown.has(code) && !new RegExp(`^\\s+${code}:`, 'mu').test(browser))
  assert.ok(codes.size > 20, `found only ${codes.size} codes`)
  assert.deepEqual(missing, [])
})
