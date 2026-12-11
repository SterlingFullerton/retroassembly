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

async function keyboardMapping(page: Page) {
  const response = await page.request.get('/api/v1/preference')
  const preference = await response.json()
  return preference.input.keyboardMapping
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

test('on a wide screen the arrows read the settings column by column', async ({ page, pages: { login }, user }) => {
  await page.setViewportSize({ height: 1080, width: 1920 })
  await login.login(user)
  await page.goto('/library/settings')
  // Display on the left; Language, Theme and Accessibility on the right
  const menus = page.getByRole('combobox')
  await expect(menus.nth(5)).toBeVisible()
  const showFocusIndicators = menus.nth(0)
  const interfaceLanguage = menus.nth(1)
  const timeFormat = menus.nth(3)
  // Down from the left column's last setting is the top of the right column, not the first one lower on the screen
  await showFocusIndicators.focus()
  await page.keyboard.press('ArrowDown')
  await expect(interfaceLanguage).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(showFocusIndicators).toBeFocused()
  // Across, the setting nearest in height in the other column, and back
  const showGameTitles = page.getByRole('switch', { name: 'Show game titles' })
  await showGameTitles.focus()
  await page.keyboard.press('ArrowRight')
  await expect(timeFormat).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(showGameTitles).toBeFocused()
})

test('down on a console goes through every setting, not past them to a wide one', async ({
  page,
  pages: { login },
  user,
}) => {
  await login.login(user)
  await page.goto('/library/settings/consoles/nes')
  const back = page.getByRole('link', { name: 'Back' })
  await expect(back).toBeVisible()
  await back.focus()
  // Emulator options spans the page, so it counted as straight below Back, past the controls and menus on the right
  const shader = page.getByRole('combobox').first()
  for (let step = 0; step < 12 && !(await shader.evaluate((menu) => menu === document.activeElement)); step += 1) {
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('button', { name: 'Emulator options' })).not.toBeFocused()
  }
  await expect(shader).toBeFocused()
})

test('the arrows reach the key rows in the controls without changing a key', async ({
  page,
  pages: { login },
  user,
}) => {
  await login.login(user)
  const before = await keyboardMapping(page)
  await page.goto('/library/settings/controls')
  const keyboard = page.getByRole('radio', { name: 'Keyboard' })
  await expect(keyboard).toBeVisible()
  await keyboard.focus()
  // A row takes a key only once it's pressed, so the arrows walk down the rows as over any button
  for (const row of ['Up', 'Down', 'Left', 'Right']) {
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('button', { name: new RegExp(`^${row}:`, 'u') })).toBeFocused()
  }
  expect(await keyboardMapping(page)).toEqual(before)
})
