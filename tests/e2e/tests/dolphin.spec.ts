import path from 'node:path'
import { expect, mergeTests, type Page } from '@playwright/test'
import fs from 'fs-extra'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, userTest)

// A GameCube game, as far as the app can tell: it's played by the Dolphin web player in a frame, and here the player is
// a stand-in page that answers its messages as the player would (see src/emulator/dolphin/dolphin-embed.js), so no
// emulator runs. What's checked is the app's side: the frame, what it's told, and the menu's commands
const gameFile = path.join('tests', 'e2e', 'fixtures', 'files', 'roms', 'gc', 'dolphin-test.iso')

// Every command the stand-in is sent, kept on the game's page, which outlives the frame
const standInPlayer = `<!doctype html>
<script>
  let host = null
  const commands = (parent.dolphinCommands ??= [])
  function post(message, transfer = []) {
    parent.postMessage({ source: 'dolphin', ...message }, host, transfer)
  }
  async function picture() {
    const canvas = new OffscreenCanvas(4, 3)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return await blob.arrayBuffer()
  }
  addEventListener('message', async (event) => {
    const { args, command, id, target } = event.data ?? {}
    if (target !== 'dolphin' || event.source !== parent) return
    host ??= event.origin
    commands.push({ args: command === 'start' ? args : undefined, command })
    const reply = (value, transfer) => post({ id, ok: true, reply: true, value }, transfer)
    if (command === 'hello') reply({ finished: false, protocol: 1, ready: true, running: false, unsupported: [] })
    else if (command === 'start') {
      reply('starting')
      setTimeout(() => post({ event: 'running', gameId: 'GTST01' }), 50)
    } else if (command === 'saveState') {
      const data = new Uint8Array([1, 2, 3]).buffer
      reply({ data }, [data])
    } else if (command === 'screenshot') {
      const data = await picture()
      reply({ data }, [data])
    } else if (command === 'getSaves') reply({ files: [], gameId: 'GTST01' })
    else reply(command)
  })
</script>`

/** What the stand-in player has been sent so far */
async function sentCommands(page: Page) {
  const sent = await page.evaluate(() => Reflect.get(globalThis, 'dolphinCommands') ?? [])
  return sent as { args?: any; command: string }[]
}

async function sentCommandNames(page: Page) {
  const sent = await sentCommands(page)
  return sent.map(({ command }) => command)
}

test.beforeAll(async () => {
  await fs.ensureDir(path.dirname(gameFile))
  await fs.writeFile(gameFile, Buffer.alloc(4096, 1))
})

// Tagged: the game goes into the library every test account shares, and a console with games there is offered in Add to
// accounts that haven't chosen their consoles, in place of the usual ones
test(
  'plays a GameCube game in the Dolphin player’s frame',
  { tag: '@state' },
  async ({ page, pages: { library, login }, user }) => {
    await page.route('**/dolphin/*/index.html*', async (route) => {
      await route.fulfill({
        body: standInPlayer,
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      })
    })
    await login.login(user)
    // The GameCube among this account's consoles, for Add to offer it
    const chosen = await page.request.post('/api/v1/preference', {
      data: { ui: { platforms: ['gb', 'gba', 'gc', 'nes', 'snes'] } },
    })
    expect(chosen.ok()).toBe(true)
    await library.uploadROMs([{ path: gameFile, platform: 'gc', platformName: 'Nintendo GameCube' }])

    await page.getByText('dolphin-test').first().click()
    // A GameCube game's page is cross-origin isolated, for the player's threads
    await expect.poll(() => page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true)

    const recorded = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/launch_records'),
    )
    await page.getByTestId('play-start').click()
    await recorded

    const frame = page.getByTestId('dolphin-player')
    await expect(frame).toBeVisible()
    await expect(frame).toHaveAttribute('allow', 'gamepad; autoplay; fullscreen; cross-origin-isolated')
    const { origin } = new URL(page.url())
    const src = await frame.getAttribute('src')
    expect(src).toMatch(/\/dolphin\/[0-9a-f]{16}\/index\.html\?embed=&host=/u)
    expect(new URL(src ?? '').searchParams.get('host')).toBe(origin)

    const sent = await sentCommands(page)
    const start = sent.find(({ command }) => command === 'start')
    expect(start?.args.game.name).toMatch(/\.iso$/u)
    expect(new URL(start?.args.game.url).pathname).toMatch(/^\/api\/v1\/files\//u)
    expect(start?.args.settings.speedLimit).toBe(true)

    // The menu pauses the game, after a picture of it for a snapshot
    await page.getByTestId('dolphin-menu').click()
    await expect(page.locator('.pause-item-resume')).toBeVisible()
    await expect.poll(async () => await sentCommandNames(page)).toContain('pause')

    // A snapshot is the player's own, kept with the game's
    const saved = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/states'),
    )
    await page.getByTestId('pause-save').click()
    const savedResponse = await saved
    expect(savedResponse.ok()).toBe(true)
    expect(await sentCommandNames(page)).toContain('saveState')

    // Resume runs it again
    await page.locator('.pause-item-resume').click()
    await expect.poll(async () => await sentCommandNames(page)).toContain('resume')

    // Exit stops the player and takes its frame away
    await page.getByTestId('dolphin-menu').click()
    await page.getByTestId('pause-exit').click()
    await page.getByTestId('pause-save-exit').click()
    await expect(frame).toHaveCount(0)
    expect(await sentCommandNames(page)).toContain('stop')
  },
)
