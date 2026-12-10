import { expect, mergeTests, type Page } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, userTest)

function accountButton(page: Page) {
  return page.getByRole('button', { name: 'Account' }).first()
}

async function coverSize(page: Page) {
  const response = await page.request.get('/api/v1/preference')
  const preference = await response.json()
  return preference.ui.libraryCoverSize
}

test('about opened from the account menu with the keyboard stays open', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  await accountButton(page).focus()
  await page.keyboard.press('Enter')
  const about = page.getByRole('menuitem', { name: 'About' })
  await expect(page.getByRole('menu')).toBeVisible()
  while (!(await about.evaluate((item) => item === document.activeElement))) {
    await page.keyboard.press('ArrowDown')
  }
  // The same Enter that chose About used to press the dialog's Close too
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.waitForTimeout(500)
  await expect(dialog).toBeVisible()
  // Closing it goes back to the account button, rather than leaving the focus nowhere
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(accountButton(page)).toBeFocused()
})

test('down stops at each row of the settings', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  await page.goto('/library/settings')
  const coverSizes = page.getByRole('radio')
  await expect(coverSizes.first()).toBeVisible()
  await coverSizes.first().focus()
  // From the cover sizes on the left, the switches on the right come next, not the first wide menu further down
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('switch', { name: 'Show game titles' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('switch', { name: 'Show region on game titles' })).toBeFocused()
})

test('moving over the cover sizes leaves the setting as it is', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  await page.goto('/library/settings')
  const before = await coverSize(page)
  expect(before).not.toBe('small')
  await page.getByRole('switch', { name: 'Show game titles' }).focus()
  // Up onto the sizes (the nearest is Extra-Large, at the right), and along them to Small, past the one that's chosen
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[role="radio"][value="extra-large"]')).toBeFocused()
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press('ArrowLeft')
  }
  await expect(page.locator('[role="radio"][value="small"]')).toBeFocused()
  await page.waitForTimeout(500)
  expect(await coverSize(page)).toBe(before)
  // Enter chooses the one with the focus
  await page.keyboard.press('Enter')
  await expect.poll(() => coverSize(page)).toBe('small')
})
