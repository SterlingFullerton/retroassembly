import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  changeListFilters,
  changeListSort,
  clearListFilters,
  readListFilters,
  toggleValue,
  withQuery,
} from '#@/pages/library/components/game-list/list-filters.ts'

const none = { favorite: false, genres: [], players: '', publishers: [], together: false }

await describe('a game list’s filters in its address', async () => {
  await it('reads the filters that are on', () => {
    assert.deepEqual(readListFilters('?favorite=1&players=3&together=1&genre=Racing&genre=Puzzle&publisher=-'), {
      favorite: true,
      genres: ['Racing', 'Puzzle'],
      players: '3',
      publishers: ['-'],
      together: true,
    })
    assert.deepEqual(readListFilters(''), none)
  })

  await it('takes players it doesn’t offer as any, and together as off without players', () => {
    assert.deepEqual(readListFilters('?players=9&together=1'), none)
  })

  await it('changes one filter and keeps the rest, the sort and the search, from the first page', () => {
    const search = '?q=mario&sort=name&direction=desc&page=3&favorite=1'
    assert.equal(changeListFilters(search, { players: '2' }), 'q=mario&sort=name&direction=desc&favorite=1&players=2')
    assert.equal(changeListFilters(search, { favorite: false }), 'q=mario&sort=name&direction=desc')
  })

  await it('drops together with the players it counts against', () => {
    assert.equal(changeListFilters('?players=2&together=1', { players: '' }), '')
    assert.equal(changeListFilters('?players=2', { together: true }), 'players=2&together=1')
  })

  await it('clears every filter and keeps the sort and the search', () => {
    assert.equal(clearListFilters('?q=mario&sort=name&favorite=1&players=4&together=1&page=2'), 'q=mario&sort=name')
  })

  await it('sorts another way without losing a filter', () => {
    assert.equal(
      changeListSort('?favorite=1&players=2&page=4&sort=name&direction=asc', { direction: 'desc', sort: 'added' }),
      'favorite=1&players=2&sort=added&direction=desc',
    )
    assert.equal(changeListSort('?q=mario&sort=name&direction=asc', { sort: 'match' }), 'q=mario&sort=match')
  })

  await it('gives a page’s address with or without a query', () => {
    assert.equal(withQuery('/library/platform/n64', 'players=2'), '/library/platform/n64?players=2')
    assert.equal(withQuery('/library/platform/n64', ''), '/library/platform/n64')
  })

  await it('keeps a genre and a publisher for each one chosen, once each', () => {
    assert.equal(
      changeListFilters('?sort=name&genre=Racing', { genres: ['Racing', 'Puzzle', 'Puzzle'] }),
      'sort=name&genre=Racing&genre=Puzzle',
    )
    assert.equal(changeListFilters('?genre=Racing&publisher=Sega+%26+Co', { genres: [] }), 'publisher=Sega+%26+Co')
    assert.deepEqual(readListFilters('?publisher=Sega+%26+Co&publisher=Sega+%26+Co').publishers, ['Sega & Co'])
    assert.equal(clearListFilters('?q=kart&genre=Racing&publisher=-&favorite=1'), 'q=kart')
  })

  await it('chooses a value, or takes it back', () => {
    assert.deepEqual(toggleValue(['Racing'], 'Puzzle'), ['Racing', 'Puzzle'])
    assert.deepEqual(toggleValue(['Racing', 'Puzzle'], 'Racing'), ['Puzzle'])
  })
})
