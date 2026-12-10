import { expect, mergeTests } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, userTest)

// The theme is kept in this browser's own localStorage — it never reaches the server — so this stays in the
// parallel suite
test('choose a theme and keep it across a reload', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  await page.goto('library/settings/appearance', { waitUntil: 'load' })

  const theme = page.locator('label').filter({ hasText: 'Theme' })
  await expect(theme).toBeVisible()
  await theme.locator('button').click()
  await page.getByRole('option', { name: 'Dark' }).click()

  // The choice lands on <html> and in localStorage, and a reload keeps it
  await expect(page.locator('html')).toHaveClass(/\bdark\b/u)
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')

  await page.reload({ waitUntil: 'load' })
  await expect(page.locator('html')).toHaveClass(/\bdark\b/u)
})

// What a console's speed test found is kept in this browser, and so are the settings it recommends once applied
test('apply the settings a speed test recommended', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  await page.evaluate(() => {
    localStorage.setItem(
      'retroassembly-auto-tune',
      JSON.stringify({ enabled: true, games: { 'genesis_plus_gx:a': { level: 2 } } }),
    )
    localStorage.setItem(
      'retroassembly-speed-tests',
      JSON.stringify({ genesis_plus_gx: { at: Date.now(), recommended: ['genesis_plus_gx_frameskip'] } }),
    )
  })
  await page.goto('library/settings/consoles/genesis#performance', { waitUntil: 'load' })

  const performance = page.locator('#performance')
  await expect(performance.getByText('1 recommended')).toBeVisible()
  await expect(performance.getByRole('listitem').filter({ hasText: 'Frame skipping' })).toContainText('Recommended')
  // Nothing is lowered until the player applies it, and what auto-tuning kept is gone
  expect(await page.evaluate(() => localStorage.getItem('retroassembly-device-settings'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('retroassembly-auto-tune'))).toBeNull()

  await performance.getByTestId('apply-recommended').click()
  await expect(performance.getByText('1 step lower')).toBeVisible()
  await expect(performance.getByText('Recommended', { exact: true })).toHaveCount(0)
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('retroassembly-device-settings') ?? '{}'))
  expect(kept.core.genesis_plus_gx).toEqual({ genesis_plus_gx_frameskip: 'auto' })

  await performance.getByRole('button', { name: 'Use defaults' }).click()
  await expect(performance.getByText('1 recommended')).toBeVisible()
})

// Emulator options are kept on the device too. The DS's emulator by default, melonDS DS, offers the screen layout
test('choose a DS screen layout and keep it across a reload', async ({ page, pages: { login }, user }) => {
  await login.login(user)
  // The DS isn't among the consoles a new account starts with
  const shown = await page.request.post('api/v1/preference', { data: { ui: { platforms: ['nds', 'nes'] } } })
  expect(shown.ok()).toBe(true)
  await page.goto('library/settings/consoles/nds', { waitUntil: 'load' })

  const options = page.getByRole('button', { name: 'Emulator options' })
  await options.click()
  const layout = page.locator('label').filter({ hasText: 'Screen layout' })
  await expect(layout.getByRole('combobox')).toHaveText('Top/Bottom')
  await layout.getByRole('combobox').click()
  // Turning the picture is the pause menu's Rotate, so the emulator's turned layouts aren't offered
  await expect(page.getByRole('option', { name: /rotate/iu })).toHaveCount(0)
  await page.getByRole('option', { exact: true, name: 'Left/Right' }).click()
  await expect(layout.getByRole('combobox')).toHaveText('Left/Right')

  await page.reload({ waitUntil: 'load' })
  await page.getByRole('button', { name: 'Emulator options' }).click()
  await expect(page.locator('label').filter({ hasText: 'Screen layout' }).getByRole('combobox')).toHaveText(
    'Left/Right',
  )
})
