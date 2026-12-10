import path from 'node:path'
import { expect, mergeTests } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as romsTest } from '../fixtures/roms.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, romsTest, userTest)

test("download a backup of a game's saves and restore it", async ({
  page,
  pages: { library, login },
  roms,
  user,
}, testInfo) => {
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))

  await page.getByText('babelblox').click()
  // A game without saves has no backup to download, only one to restore
  await expect(page.getByRole('button', { name: 'Restore backup' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Download backup' })).toHaveCount(0)

  await library.launchGame('start')
  await page.keyboard.press('Escape')
  await page.getByTestId('pause-exit').click()
  await page.getByTestId('pause-save-exit').click()
  await page.locator('#canvas').waitFor({ state: 'detached' })

  const downloading = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download backup' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^babelblox saves \d{4}-\d{2}-\d{2}\.zip$/u)
  const backup = path.join(testInfo.outputDir, 'backup.zip')
  await download.saveAs(backup)

  // Restored where it was made, there's nothing in it the player doesn't have
  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Restore backup' }).click()
  const chooser = await choosing
  await chooser.setFiles(backup)
  await expect(page.getByText('Everything in this backup is already here.')).toBeVisible()
})
