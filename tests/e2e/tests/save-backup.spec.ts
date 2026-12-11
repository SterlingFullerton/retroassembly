import path from 'node:path'
import { expect, mergeTests } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as romsTest } from '../fixtures/roms.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, romsTest, userTest)

test('download a backup of every save in the settings and restore it', async ({
  page,
  pages: { library, login },
  roms,
  user,
}, testInfo) => {
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))

  // A game's page has no backup of its own
  await page.getByText('babelblox').click()
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restore backup' })).toHaveCount(0)

  // With no saves yet, there's nothing to download, and the page says so
  await page.goto('library/settings/account', { waitUntil: 'load' })
  const backup = page.getByTestId('save-backup')
  await backup.getByRole('button', { name: 'Prepare backup' }).click()
  await expect(backup.getByText('You have no saves to back up yet.')).toBeVisible()

  await page.goBack()
  await library.launchGame('start')
  await page.keyboard.press('Escape')
  await page.getByTestId('pause-exit').click()
  await page.getByTestId('pause-save-exit').click()
  await page.locator('#canvas').waitFor({ state: 'detached' })

  await page.goto('library/settings/account', { waitUntil: 'load' })
  // Preparing says what there is, and offers the file
  await backup.getByRole('button', { name: 'Prepare backup' }).click()
  await expect(backup.getByTestId('save-backup-parts')).toContainText('Backup ready')
  await expect(backup.getByTestId('save-backup-parts').getByRole('definition').first()).toHaveText('1')
  const downloading = page.waitForEvent('download')
  await backup.getByRole('link', { name: /Download backup/u }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^RetroAssembly saves \d{4}-\d{2}-\d{2}\.zip$/u)
  const file = path.join(testInfo.outputDir, 'backup.zip')
  await download.saveAs(file)

  // Restored where it was made, there's nothing in it the player doesn't have
  let choosing = page.waitForEvent('filechooser')
  await backup.getByRole('button', { name: 'Restore backup' }).click()
  const chooser = await choosing
  await chooser.setFiles(file)
  await expect(backup.getByText('Everything in this backup is already here.')).toBeVisible()

  // A file that isn't a backup is refused, in the server's words
  choosing = page.waitForEvent('filechooser')
  await backup.getByRole('button', { name: 'Restore backup' }).click()
  const again = await choosing
  await again.setFiles({ buffer: Buffer.from('not a zip'), mimeType: 'application/zip', name: 'other.zip' })
  await expect(backup.getByText("This file isn't a saves backup")).toBeVisible()
})
