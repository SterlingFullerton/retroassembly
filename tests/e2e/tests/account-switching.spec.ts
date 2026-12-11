import { expect, mergeTests, type Page } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(userTest, pagesTest)

function accountButton(page: Page) {
  return page.getByRole('button', { exact: true, name: 'Account' }).first()
}

// The first other account is added in the settings: with one account, the menu has nothing about others
async function addAccount(page: Page, user: { password: string; username: string }) {
  await page.goto('/library/settings/account')
  await page.getByRole('button', { name: 'Add another account' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Add another account' })
  await dialog.getByLabel('Username').fill(user.username)
  await dialog.locator('input[name=password]').fill(user.password)
  return dialog
}

// A player's account goes back and forth without a password; an admin's asks for its own
test('two accounts on one browser switch, and an admin asks for its password', async ({
  adminUser,
  page,
  pages: { login },
  user,
}) => {
  await login.login(user)
  await accountButton(page).click()
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Add another account' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  const dialog = await addAccount(page, adminUser)
  await dialog.getByRole('button', { name: 'Log in' }).click()
  await expect(dialog).toBeHidden()

  // Now the admin, with the player waiting
  await accountButton(page).click()
  const back = page.getByRole('menuitem', { name: `Switch to ${user.username}` })
  await expect(back).toBeVisible()
  await back.click()
  await expect(page).toHaveURL(/library/u)

  // And the player, with the admin waiting behind its password
  await accountButton(page).click()
  const toAdmin = page.getByRole('menuitem', { name: `Switch to ${adminUser.username}` })
  await expect(toAdmin).toBeVisible()
  await toAdmin.click()
  const ask = page.getByRole('alertdialog', { name: `Switch to ${adminUser.username}` })
  await ask.locator('input[name=password]').fill('not-its-password')
  await ask.getByRole('button', { name: 'Switch' }).click()
  await expect(ask.getByRole('alert')).toBeVisible()
  await ask.locator('input[name=password]').fill(adminUser.password)
  await ask.getByRole('button', { name: 'Switch' }).click()
  await expect(ask).toBeHidden()
  await accountButton(page).click()
  await expect(page.getByRole('menuitem', { name: `Switch to ${user.username}` })).toBeVisible()
})

// Logging out of one leaves the other, which the login page offers
test('logging out of one account leaves the other on the login page', async ({
  adminUser,
  page,
  pages: { library, login },
  user,
}) => {
  await login.login(adminUser)
  const dialog = await addAccount(page, user)
  await dialog.getByRole('button', { name: 'Log in' }).click()
  await expect(dialog).toBeHidden()

  await library.gotoSettings('account')
  await expect(page.getByText('Accounts on this device')).toBeVisible()
  await expect(page.getByRole('button', { name: `Log out ${adminUser.username}` })).toBeVisible()

  await accountButton(page).click()
  await page.getByRole('menuitem', { name: 'Log out' }).click()
  await expect(page.getByRole('button', { name: 'Log out of all accounts' })).toBeVisible()
  await page.getByRole('alertdialog').getByRole('button', { exact: true, name: 'Log out' }).click()
  await expect(page).toHaveURL(new RegExp(login.url, 'u'))

  const offered = page.getByRole('button', { name: `Switch to ${adminUser.username}` })
  await expect(offered).toBeVisible()
  await offered.click()
  const ask = page.getByRole('alertdialog', { name: `Switch to ${adminUser.username}` })
  await ask.locator('input[name=password]').fill(adminUser.password)
  await ask.getByRole('button', { name: 'Switch' }).click()
  await expect(page).toHaveURL(/library/u)
  // The player's session ended with its log out, so nothing waits now
  await accountButton(page).click()
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Add another account' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: `Switch to ${user.username}` })).toHaveCount(0)
})
