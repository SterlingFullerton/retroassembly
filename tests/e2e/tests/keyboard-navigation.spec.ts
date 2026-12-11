import { expect, mergeTests, type Page } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as romsTest } from '../fixtures/roms.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, romsTest, userTest)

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

test('beside the accounts, the arrows keep to the list or to the chosen account', async ({
  adminUser,
  page,
  pages: { login },
  user,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 })
  await login.login(adminUser)
  await page.goto('/library/settings/server')
  const list = page.getByRole('navigation', { name: 'Accounts' })
  // Someone else's account, whose details have the most in them
  await list.getByRole('button', { name: user.username }).click()
  const chosen = list.locator('[aria-current="true"]')
  await expect(chosen).toContainText(user.username)
  // Right goes to the top of the details, and up from there leaves both for the page's heading
  await chosen.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('textbox', { name: 'Username' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('button', { name: 'Add account' })).toBeFocused()
  // The list is beside the details, and one of its accounts was nearer below Rename than the details' next control
  await page.getByRole('button', { name: 'Rename' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(list.locator(':focus')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Rename' })).not.toBeFocused()
  // Left goes to the account whose details these are, not to the one level with where you were
  await page.getByRole('button', { name: 'Delete account' }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(chosen).toBeFocused()
  // Up the list stays in it
  await page.keyboard.press('ArrowUp')
  await expect(list.locator(':focus')).toHaveCount(1)
  await expect(chosen).not.toBeFocused()
})

test('in the media viewer a controller turns the slides and plays the video', async ({
  page,
  pages: { library, login },
  roms,
  user,
}) => {
  // A controller whose buttons the test presses, and a count of the times a video was told to play
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = { axes: [0, 0, 0, 0], buttons, connected: true, id: 'Test controller', index: 0, mapping: 'standard' }
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{ ...pad, buttons: buttons.map((button) => ({ ...button })), timestamp: performance.now() }],
    })
    let plays = 0
    HTMLMediaElement.prototype.play = function play() {
      plays += 1
      return Promise.resolve()
    }
    Object.assign(globalThis, {
      async pressTestButton(index: number) {
        Object.assign(buttons[index], { pressed: true, value: 1 })
        await new Promise((resolve) => {
          setTimeout(resolve, 150)
        })
        Object.assign(buttons[index], { pressed: false, value: 0 })
        await new Promise((resolve) => {
          setTimeout(resolve, 150)
        })
      },
      testPlays: () => plays,
    })
  })
  // The game as the server has it, with a picture and a video of its own: the library is shared, so they aren't added
  await page.route('**/api/v1/pages/library/rom?*', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    if (data.rom) {
      data.rom.gameThumbnailFileIds = 'picture.png,video.mp4'
    }
    await route.fulfill({ json: data, response })
  })
  function press(index: number) {
    return page.evaluate((button) => Reflect.get(globalThis, 'pressTestButton')(button), index)
  }
  function plays() {
    return page.evaluate(() => Reflect.get(globalThis, 'testPlays')())
  }
  await page.setViewportSize({ height: 800, width: 1280 })
  await login.login(user)
  await library.uploadROMs(roms.slice(0, 1))
  await page.getByText('babelblox').click()
  await page.getByRole('button', { name: 'Open video' }).click()
  const viewer = page.getByRole('dialog')
  const close = viewer.getByRole('button', { name: 'Close' })
  await expect(close).toBeFocused()
  await expect(viewer.getByText('Play / Pause')).toBeVisible()
  // Confirm, a standard controller's button 1, plays the video on show, where it used to press Close
  await press(1)
  expect(await plays()).toBe(1)
  await expect(close).toBeVisible()
  // Left, button 14, turns to the picture before it, which Confirm doesn't play: it presses Close, as the bar says
  await press(14)
  await expect(viewer.getByRole('button', { name: 'Previous' })).toHaveCount(0)
  await expect(viewer.getByText('Play / Pause')).toHaveCount(0)
  await expect(close).toBeFocused()
  // Right, button 15, turns back to the video; the back button, 0, closes the viewer
  await press(15)
  await expect(viewer.getByRole('button', { name: 'Next' })).toHaveCount(0)
  await press(0)
  await expect(viewer).toHaveCount(0)
  expect(await plays()).toBe(1)
})
