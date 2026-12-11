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
  await page.goto('library/settings/saves', { waitUntil: 'load' })
  const backup = page.getByTestId('save-backup')
  const list = page.getByTestId('saves-list')
  await expect(list.getByText('You have no saves yet.')).toBeVisible()
  await backup.getByRole('button', { name: 'Prepare backup' }).click()
  await expect(backup.getByText('You have no saves to back up yet.')).toBeVisible()

  await page.goBack()
  await library.launchGame('start')
  await page.keyboard.press('Escape')
  await page.getByTestId('pause-exit').click()
  await page.getByTestId('pause-save-exit').click()
  await page.locator('#canvas').waitFor({ state: 'detached' })

  await page.goto('library/settings/saves', { waitUntil: 'load' })
  // The game is listed with what was saved of it, and what the saves take
  const game = list.getByTestId('saves-game')
  await expect(game).toHaveCount(1)
  await expect(game.getByRole('link', { name: 'babelblox' })).toBeVisible()
  await expect(game.getByText('Not in the library')).toHaveCount(0)
  await expect(page.getByTestId('saves-used')).toContainText('used')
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

  // The game has its cover beside its name
  await expect(game.locator('img')).toBeVisible()

  // Automatic snapshots past the newest three are cleaned up once that's confirmed; the rest of the saves stay
  await expect(game.getByRole('button', { name: 'Delete older snapshots' })).toHaveCount(0)
  await page.evaluate(async () => {
    const answer = await fetch('/api/v1/saves')
    const saves = await answer.json()
    for (let index = 0; index < 5; index += 1) {
      const form = new FormData()
      form.set('core', 'fceumm')
      form.set('rom', saves.games[0].id)
      form.set('type', 'auto')
      form.set('state', new Blob(['state']), 'blob')
      form.set('thumbnail', new Blob(['thumbnail']), 'blob')
      await fetch('/api/v1/states', { body: form, method: 'POST' })
    }
  })
  await page.reload({ waitUntil: 'load' })
  await expect(page.getByTestId('saves-delete-older')).toBeVisible()
  await game.getByRole('button', { name: 'Delete older snapshots' }).click()
  await page.keyboard.press('Escape')
  await expect(game.getByRole('button', { name: 'Delete older snapshots' })).toBeFocused()
  await game.getByRole('button', { name: 'Delete older snapshots' }).click()
  const cleaning = page.getByRole('alertdialog')
  await expect(cleaning).toContainText('Delete older snapshots of babelblox?')
  await expect(cleaning).toContainText(/This deletes \d+ automatic snapshots? and frees/u)
  await cleaning.getByRole('button', { name: 'Delete' }).click()
  await expect(list.getByRole('button', { name: 'Delete older snapshots' })).toHaveCount(0)
  await expect(page.getByTestId('saves-delete-older')).toHaveCount(0)
  await expect(game).toHaveCount(1)
  // The button that cleaned up is gone: the focus stays on the game's row, for a controller to carry on from
  await expect(game.getByRole('link', { name: 'Download saves' })).toBeFocused()

  // A game's snapshots are managed one at a time: listed, and deleted once that's confirmed
  await game.getByRole('button', { name: 'Manage snapshots' }).click()
  const managing = page.getByRole('dialog')
  await expect(managing).toContainText('Snapshots of babelblox')
  const snapshots = managing.getByTestId('saves-snapshots').getByRole('listitem')
  await expect(snapshots.first()).toBeVisible()
  const before = await snapshots.count()
  expect(before).toBeGreaterThanOrEqual(3)
  await expect(managing.getByText('Automatic').first()).toBeVisible()
  await snapshots.first().getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(snapshots).toHaveCount(before - 1)
  // The focus moves to the snapshot that took the deleted one's place
  await expect(snapshots.first().getByRole('button', { name: 'Delete' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(managing).toHaveCount(0)
  await expect(game.getByRole('button', { name: 'Manage snapshots' })).toBeFocused()

  // A game's saves are downloaded on their own, and deleted once that's confirmed
  const downloadingOne = page.waitForEvent('download')
  await game.getByRole('link', { name: 'Download saves' }).click()
  const one = await downloadingOne
  expect(one.suggestedFilename()).toMatch(/^babelblox saves \d{4}-\d{2}-\d{2}\.zip$/u)
  // Backing out of the question keeps the saves, and the focus returns to the button that asked
  await game.getByRole('button', { name: 'Delete saves' }).click()
  await page.keyboard.press('Escape')
  await expect(game.getByRole('button', { name: 'Delete saves' })).toBeFocused()
  await expect(game).toHaveCount(1)
  await game.getByRole('button', { name: 'Delete saves' }).click()
  const asking = page.getByRole('alertdialog')
  await expect(asking).toContainText('Delete your saves of babelblox?')
  await asking.getByRole('button', { name: 'Delete' }).click()
  await expect(list.getByText('You have no saves yet.')).toBeVisible()

  // The account's own page no longer holds the backup
  await page.goto('library/settings/account', { waitUntil: 'load' })
  await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible()
  await expect(page.getByTestId('save-backup')).toHaveCount(0)
})
