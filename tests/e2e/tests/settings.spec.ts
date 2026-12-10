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
