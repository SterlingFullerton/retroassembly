import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getSearchMatchRanges } from '#@/utils/isomorphic/search.ts'

// How a search ranks games is tested with the server's search, in server/internal/search
await describe('game search', async () => {
  await it('highlights the matched start of each word', () => {
    const title = 'Legend of Zelda, The - A Link to the Past'
    assert.deepEqual(
      getSearchMatchRanges(title, 'zel lin').map(([start, end]) => title.slice(start, end)),
      ['Zel', 'Lin'],
    )
    assert.deepEqual(
      getSearchMatchRanges('Pokémon Diamond', 'poke').map(([start, end]) => 'Pokémon Diamond'.slice(start, end)),
      ['Poké'],
    )
  })
})
