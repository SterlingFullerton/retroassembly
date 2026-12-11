import { expect, mergeTests, type Page } from '@playwright/test'
import { test as pagesTest } from '../fixtures/pages.ts'
import { test as romsTest } from '../fixtures/roms.ts'
import { test as userTest } from '../fixtures/user.ts'

const test = mergeTests(pagesTest, romsTest, userTest)

// The page has the button twice, in its header and above the list, one of them hidden by the screen's width
function filtersButton(page: Page) {
  return page.getByTestId('filters-button').filter({ visible: true })
}

function chips(page: Page) {
  return page.getByTestId('active-filters')
}

test('filter a console’s games to the favorites, then take the filter off its chip', async ({
  page,
  pages: { library, login },
  roms,
  user,
}) => {
  await login.login(user)
  const nes = roms.filter(({ platform }) => platform === 'nes')
  await library.uploadROMs(nes)
  await page.goto('library/platform/nes')
  await expect(page.locator('.game-entry')).toHaveCount(2)
  await page.locator('.game-entry').first().hover()
  await page.getByLabel('add to favorites').first().click()

  await filtersButton(page).click()
  const dialog = page.getByRole('dialog', { name: 'Filters' })
  await dialog.getByRole('button', { name: 'Favorites only' }).click()
  // The list changes behind the panel, and the address keeps the filter
  await expect(page).toHaveURL(/favorite=1/u)
  await expect(page.locator('.game-entry')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  // Closing it goes back to the button, which says how many filters are on
  await expect(filtersButton(page)).toBeFocused()
  await expect(filtersButton(page)).toHaveAccessibleName('Filters (1)')

  await chips(page).getByRole('link', { name: 'Remove filter: Favorites' }).click()
  await expect(page).not.toHaveURL(/favorite/u)
  await expect(page.locator('.game-entry')).toHaveCount(2)
  await expect(chips(page)).toHaveCount(0)
})

test('filters that leave no games are named, and can be cleared', async ({
  page,
  pages: { library, login },
  roms,
  user,
}) => {
  await login.login(user)
  const nes = roms.filter(({ platform }) => platform === 'nes')
  await library.uploadROMs(nes)
  // Sorted by name, which the filters and Clear all leave as it is
  await page.goto('library/platform/nes?sort=name')

  await filtersButton(page).click()
  const dialog = page.getByRole('dialog', { name: 'Filters' })
  const together = dialog.getByRole('button', { name: 'Only what can be played together here' })
  await expect(together).toBeDisabled()
  // Homebrew games, which the game info database has no players for
  await dialog.getByRole('button', { name: '4+ players' }).click()
  await together.click()
  await expect(page).toHaveURL(/players=4.*together=1/u)
  await dialog.getByRole('button', { name: 'Done' }).click()

  await expect(page.locator('.game-entry')).toHaveCount(0)
  const empty = page.getByTestId('no-filter-matches')
  await expect(empty).toContainText('No games match these filters: 4+ players and Playable together here')
  await expect(chips(page).getByRole('link')).toHaveCount(3)

  await empty.getByRole('link', { name: 'Clear all' }).click()
  await expect(page.locator('.game-entry')).toHaveCount(2)
  await expect(page).toHaveURL(/platform\/nes\?sort=name$/u)
})

test('filter a console’s games by genre and publisher, more than one of each, and keep them over a reload', async ({
  page,
  pages: { library, login },
  roms,
  user,
}) => {
  await login.login(user)
  const nes = roms.filter(({ platform }) => platform === 'nes')
  await library.uploadROMs(nes)
  // One game gets a genre and a publisher; the homebrew games have neither
  const list = await page.request.get('api/v1/pages/library/platform?platform=nes&sort=name')
  const { roms: listed } = await list.json()
  const [{ id }] = listed
  const edited = await page.request.patch(`api/v1/roms/${id}`, {
    multipart: { gameGenres: 'Action, Racing', gamePublisher: 'Acme & Sons' },
  })
  expect(edited.ok()).toBe(true)
  await page.goto('library/platform/nes')
  await expect(page.locator('.game-entry')).toHaveCount(2)

  await filtersButton(page).click()
  const dialog = page.getByRole('dialog', { name: 'Filters' })
  const genres = dialog.getByTestId('filter-genres')
  // Each of a game's genres, with how many games have it, and the games with none
  await expect(genres.getByRole('button')).toHaveText(['Action1', 'Racing1', 'Unknown1'])
  await genres.getByRole('button', { name: 'Racing' }).click()
  await expect(page).toHaveURL(/genre=Racing/u)
  await expect(page.locator('.game-entry')).toHaveCount(1)
  // A second genre adds its games
  await genres.getByRole('button', { name: 'Unknown' }).click()
  await expect(page.locator('.game-entry')).toHaveCount(2)
  // A publisher narrows them again
  await dialog.getByTestId('filter-publishers').getByRole('button', { name: 'Acme & Sons' }).click()
  await expect(page.locator('.game-entry')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(filtersButton(page)).toHaveAccessibleName('Filters (3)')

  await page.reload()
  await expect(page.locator('.game-entry')).toHaveCount(1)
  await expect(chips(page).getByRole('link', { name: /^Remove filter/u })).toHaveText([
    'Racing',
    'Unknown genre',
    'Acme & Sons',
  ])

  await chips(page).getByRole('link', { name: 'Remove filter: Acme & Sons' }).click()
  await expect(page.locator('.game-entry')).toHaveCount(2)
  await chips(page).getByRole('link', { name: 'Remove filter: Unknown genre' }).click()
  await expect(page.locator('.game-entry')).toHaveCount(1)
  await expect(page).toHaveURL(/platform\/nes\?genre=Racing$/u)
})
