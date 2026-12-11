import { expect, mergeTests, type Page } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, userTest)

interface FakePad {
  id: string
  index: number
}

const first = { id: 'First Pad (STANDARD GAMEPAD Vendor: 0001 Product: 0001)', index: 0 }
const second = { id: 'Second Pad (STANDARD GAMEPAD Vendor: 0002 Product: 0002)', index: 1 }

async function inputSettings(page: Page) {
  const response = await page.request.get('/api/v1/preference')
  const preference = await response.json()
  return preference.input
}

async function keyboardMapping(page: Page) {
  const input = await inputSettings(page)
  return input.keyboardMapping
}

async function gamepadMappings(page: Page) {
  const input = await inputSettings(page)
  return input.gamepadMappings
}

async function firstPadL1(page: Page) {
  const mappings = await gamepadMappings(page)
  return mappings[first.id]?.input_player1_l1_btn
}

async function upKey(page: Page) {
  const mapping = await keyboardMapping(page)
  return mapping.$up
}

// Controllers the browser reports, stood in for: a test has none to plug in. Each button is how far it's pressed
async function withControllers(page: Page, pads: FakePad[]) {
  await page.addInitScript((connected) => {
    const state = connected.map((pad) => ({
      ...pad,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => 0),
      connected: true,
      mapping: 'standard',
      timestamp: 0,
    }))
    Reflect.set(globalThis, 'fakePads', state)
    navigator.getGamepads = () =>
      state.map((pad) => ({
        axes: pad.axes,
        buttons: pad.buttons.map((value) => ({ pressed: value > 0.5, touched: value > 0, value })),
        connected: pad.connected,
        id: pad.id,
        index: pad.index,
        mapping: pad.mapping,
        timestamp: 0,
      })) as unknown as Gamepad[]
  }, pads)
}

async function hold(page: Page, { button, pad, value }: { button: number; pad: number; value: number }) {
  await page.evaluate(
    ([index, number, level]) => {
      const pads: { buttons: number[] }[] = Reflect.get(globalThis, 'fakePads')
      pads[index].buttons[number] = level
    },
    [pad, button, value],
  )
}

async function press(page: Page, pad: number, button: number) {
  await hold(page, { button, pad, value: 1 })
  await page.waitForTimeout(80)
  await hold(page, { button, pad, value: 0 })
  await page.waitForTimeout(120)
}

test('a key row takes its key once pressed, and Escape gives up', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  const before = await keyboardMapping(page)
  await page.goto('/library/settings/controls')
  const up = page.getByRole('button', { name: /^Up:/u })
  await up.focus()

  await page.keyboard.press('Enter')
  await expect(page.getByText('Press a key for Up')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Press a key for Up')).toBeHidden()
  await expect(up).toBeFocused()
  expect(await keyboardMapping(page)).toEqual(before)

  await page.keyboard.press('Enter')
  await page.keyboard.press('KeyW')
  await expect(page.getByRole('button', { name: 'Up: W' })).toBeVisible()
  await expect.poll(() => upKey(page)).toBe('w')

  // The arrows move again once the row has its key
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: /^Down:/u })).toBeFocused()

  // Escape pauses by default, so Pause can be given it back
  const pause = page.getByRole('button', { name: /^Pause:/u })
  await pause.click()
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('button', { name: 'Pause: P' })).toBeVisible()
  await pause.click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Pause: Escape' })).toBeVisible()

  await up.click()
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.getByRole('button', { name: 'Up: –' })).toBeVisible()
})

test('a controller moves over its drawn buttons without changing one, and a pressed one takes a button', async ({
  page,
  pages: { login },
  user,
}) => {
  await withControllers(page, [first])
  await login.login(user)
  await page.goto('/library/settings/controls')
  // Opened on the controller's side with one in use
  const gamepadTab = page.getByRole('radio', { name: 'Gamepad' })
  await expect(gamepadTab).toBeChecked()
  await expect(page.locator('[data-gamepad]')).toHaveCount(1)
  await expect(page.getByText('Player 1', { exact: true })).toBeVisible()

  await gamepadTab.focus()
  // Down to the test's button first, then the left of the drawn controller: the trigger, the shoulder button,
  // Select, then the D-pad
  await press(page, 0, 13)
  await expect(page.getByRole('button', { name: 'Test buttons' })).toBeFocused()
  for (const row of ['L2', 'L1', 'Select', 'Right']) {
    await press(page, 0, 13)
    await expect(page.getByRole('button', { name: new RegExp(`^${row}:`, 'u') })).toBeFocused()
  }
  expect(await gamepadMappings(page)).toEqual({})

  // Confirm on a row has it wait; the next button is its, and the row that had that button loses it
  const l1 = page.getByRole('button', { name: /^L1:/u })
  await l1.focus()
  await press(page, 0, 1)
  await expect(page.getByText('Press a gamepad button for L1')).toBeVisible()
  await press(page, 0, 5)
  await expect(page.getByRole('button', { name: 'L1: R1' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'R1: –' })).toBeVisible()
  await expect.poll(() => firstPadL1(page)).toBe('5')

  // A trigger part way fills its row by that much
  await hold(page, { button: 7, pad: 0, value: 0.4 })
  await expect(page.getByRole('button', { name: /^R2:/u })).toContainText('40%')
  await hold(page, { button: 7, pad: 0, value: 0 })

  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(page.getByRole('button', { name: 'L1: L1' })).toBeVisible()
  await expect.poll(() => gamepadMappings(page)).toEqual({})
})

test('another controller is made player 1, and stays the choice while it is unplugged', async ({
  page,
  pages: { login },
  user,
}) => {
  await withControllers(page, [first, second])
  await login.login(user)
  await page.goto('/library/settings/controls')
  const firstCard = page.locator('[data-gamepad="0"]')
  const secondCard = page.locator('[data-gamepad="1"]')
  await expect(firstCard.getByText('Player 1', { exact: true })).toBeVisible()

  await secondCard.getByRole('button', { name: 'Make player 1' }).focus()
  await press(page, 0, 1)
  await expect(secondCard.getByText('Player 1', { exact: true })).toBeVisible()
  await expect(secondCard.getByText('This controller now controls the menus.')).toBeVisible()
  // The way back has the focus, and only the new player 1 moves it
  const back = firstCard.getByRole('button', { name: 'Make player 1' })
  await expect(back).toBeFocused()
  await press(page, 0, 13)
  await expect(back).toBeFocused()
  await press(page, 1, 13)
  await expect(back).not.toBeFocused()
  await expect(secondCard.getByText('This controller now controls the menus.')).toBeHidden()

  await page.evaluate(() => {
    const pads: { connected: boolean }[] = Reflect.get(globalThis, 'fakePads')
    pads[1].connected = false
    globalThis.dispatchEvent(new Event('gamepaddisconnected'))
  })
  await expect(page.getByText("Your chosen controller isn't connected, so the first one is used.")).toBeVisible()
  await expect(firstCard.getByText('Player 1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Forget' }).click()
  await expect(page.getByText("Your chosen controller isn't connected")).toBeHidden()
})

test("player 1's buttons are tested without working the menus, and the test ends by itself", async ({
  page,
  pages: { login },
  user,
}) => {
  await withControllers(page, [first])
  await login.login(user)
  await page.goto('/library/settings/controls')
  const testButtons = page.getByRole('button', { name: 'Test buttons' })
  await testButtons.focus()
  await press(page, 0, 1)
  const testing = page.getByText('Menu control is disabled while testing.')
  await expect(testing).toBeVisible()

  // Back would leave the page, a direction would move, and Confirm would press what has the focus
  await press(page, 0, 0)
  await press(page, 0, 13)
  await press(page, 0, 1)
  await expect(page).toHaveURL(/settings\/controls/u)
  await expect(testing).toBeVisible()
  await expect(page.getByRole('button', { name: 'Done' })).toBeFocused()
  // A held button lights its place, and keeps the test going
  await hold(page, { button: 7, pad: 0, value: 0.4 })
  await expect(page.getByRole('button', { name: /^R2:/u })).toContainText('40%')
  await page.waitForTimeout(3500)
  await expect(testing).toBeVisible()
  await expect(page.getByText(/^Ends in/u)).toBeHidden()
  await hold(page, { button: 7, pad: 0, value: 0 })
  await expect(page.getByText('Ends in 10…')).toBeVisible()
  expect(await gamepadMappings(page)).toEqual({})

  // It ends a little after the last press, and the controller controls the menus again
  await expect(testing).toBeHidden({ timeout: 14_000 })
  await expect(testButtons).toBeFocused()
  await press(page, 0, 13)
  await expect(testButtons).not.toBeFocused()
})
