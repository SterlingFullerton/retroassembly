import { expect, mergeTests, type Page } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as romsTest } from '../fixtures/roms.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, romsTest, userTest)

// A game draws its first screens a moment after it starts, so its screen is looked at again until it's the one expected.
// The picture is named: unnamed, each look would be compared with the next numbered picture, not the same one
async function expectScreen(page: Page, name: string) {
  await expect(async () => {
    await expect(page).toHaveScreenshot(name)
  }).toPass({ timeout: 15_000 })
}

// The pause menu's Resume: its key hint at the foot of the menu says "Resume" too
function resumeItem(page: Page) {
  return page.locator('.pause-item-resume')
}

test('launch a game', async ({ page, pages: { library, login }, roms, user }) => {
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))

  await page.getByText('babelblox').click()
  await library.launchGame('start')
  await expectScreen(page, 'launch-a-game-1.png')
  await page.keyboard.press('ArrowDown', { delay: 100 })
  await expectScreen(page, 'launch-a-game-2.png')
})

test('continue a game', async ({ page, pages: { library, login }, roms, user }) => {
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))

  // The snapshots the game is continued from, as they're fetched
  const snapshots: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (decodeURIComponent(pathname).endsWith('.state')) {
      snapshots.push(pathname)
    }
  })

  await page.getByText('babelblox').click()
  await library.launchGame('start')
  await expectScreen(page, 'continue-a-game-1.png')
  await page.keyboard.press('ArrowDown', { delay: 100 })
  await expectScreen(page, 'continue-a-game-2.png')

  await page.keyboard.press('Escape')
  await page.getByTestId('pause-exit').click()
  await page.getByTestId('pause-save-exit').click()
  await page.locator('#canvas').waitFor({ state: 'detached' })
  await library.launchGame('continue')
  await expectScreen(page, 'continue-a-game-3.png')
  // From the snapshot just made, on the same page: not from the start, which fetches none
  expect(snapshots).toHaveLength(1)

  // And from the next one made, not the one before it again
  await page.keyboard.press('Escape')
  await page.getByTestId('pause-exit').click()
  await page.getByTestId('pause-save-exit').click()
  await page.locator('#canvas').waitFor({ state: 'detached' })
  await library.launchGame('continue')
  expect(snapshots.at(-1)).not.toBe(snapshots[0])
})

test('pause and resume game', async ({ page, pages: { library, login }, roms, user }) => {
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))

  await page.getByText('babelblox').click()
  await library.launchGame('start')

  await page.keyboard.press('Escape')
  await expect(resumeItem(page)).toBeVisible()

  await resumeItem(page).click()

  await expect(resumeItem(page)).not.toBeVisible()
})

test('exit game without saving', async ({ page, pages: { library, login }, roms, user }) => {
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))

  await page.getByText('babelblox').click()
  await library.launchGame('start')

  await page.keyboard.press('Escape')
  await page.getByTestId('pause-exit').click()
  await page.getByTestId('pause-exit-now').click()

  await expect(page.locator('#canvas')).not.toBeVisible()
})

// The settings that can help a slow game are the player's to apply, from the pause menu: kept on this device, with the
// game restarted where it is
test('lower a performance setting from the pause menu', async ({ page, pages: { library, login }, roms, user }) => {
  const rom = roms.find(({ platform }) => platform === 'gba')
  if (!rom) {
    throw new Error('no GBA game among the test games')
  }
  await login.login(user)
  await library.uploadROMs([rom])

  await page.getByText(rom.title).click()
  await library.launchGame('start')
  // Nothing is lowered for the player as the game starts
  expect(await page.evaluate(() => localStorage.getItem('retroassembly-device-settings'))).toBeNull()

  await page.keyboard.press('Escape')
  await page.locator('.pause-item-settings').click()
  await page.getByRole('tab', { name: 'Performance' }).click()
  const step = page.getByTestId('pause-performance-step')
  await expect(step).toHaveCount(1)
  await expect(step).toHaveAttribute('aria-pressed', 'false')
  await step.click()
  await expect(step).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('pause-restart-with-performance').click()

  await expect(page.getByTestId('pause-menu')).not.toBeVisible()
  await expect(page.locator('#canvas')).toBeVisible()
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('retroassembly-device-settings') ?? '{}'))
  expect(kept.core.mgba).toEqual({ mgba_frameskip: 'auto' })
})
