import { expect, mergeTests } from '@playwright/test'
import fs from 'fs-extra'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as romsTest } from '../fixtures/roms.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, romsTest, userTest)

test('upload roms', async ({ page, pages: { library, login }, roms, user }) => {
  await login.login(user)
  await library.uploadROMs(roms)

  await Promise.all(roms.map(({ title }) => expect(page.getByText(title)).toHaveCount(1)))
})

// Every account plays from the server's one library, and tests run side by side: this one deletes a game of its own,
// so it never takes a game from under another test. It's tagged @state because it removes games from the shared
// library: `pnpm test:parallel` skips tagged tests, and `pnpm test:state` runs them alone, one at a time.
test('delete roms', { tag: '@state' }, async ({ adminUser, page, pages: { library, login }, roms }, testInfo) => {
  const title = `e2edelete${Date.now()}`
  const romPath = testInfo.outputPath(`${title}.nes`)
  // A game no other test has: the same file would be the same game
  await fs.outputFile(romPath, Buffer.concat([await fs.readFile(roms[0].path), Buffer.from(title)]))

  await login.login(adminUser)
  await library.uploadROMs([{ path: romPath, platform: 'nes', platformName: 'NES' }])

  const game = page.locator('.game-entry').filter({ hasText: title })
  await expect(game).toHaveCount(1)
  // The menu shows with the pointer over the game
  await game.hover()
  await game.locator('xpath=..').getByLabel('menu').click()
  await page.getByText('delete the rom').click()
  await page.getByRole('button').getByText('delete').click()

  await expect(game).toHaveCount(0)
})
