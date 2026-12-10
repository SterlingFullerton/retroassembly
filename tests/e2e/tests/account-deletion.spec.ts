import { expect, mergeTests } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, userTest)

// Deleting takes the account, its saves and its history off the server for good, so this one is tagged @state:
// `pnpm test:parallel` skips it and `pnpm test:state` runs it alone, one at a time
test('delete my account', { tag: '@state' }, async ({ page, pages: { login }, user }) => {
  await login.login(user)
  await page.goto('library/settings/account', { waitUntil: 'load' })

  await page.getByRole('button', { name: 'Delete my account' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()

  // A wrong password is refused and the account stays
  await dialog.getByLabel('Current password').fill(`${user.password}1`)
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog.locator('[role="alert"]')).toBeVisible()

  // The right one deletes the account and leaves for the login page
  await dialog.getByLabel('Current password').fill(user.password)
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await page.waitForURL('**/login')

  // The account is gone: the credentials that worked a moment ago no longer sign in
  await login.login(user, false)
  await expect(page.getByText('invalid username or password')).toBeAttached()
})
