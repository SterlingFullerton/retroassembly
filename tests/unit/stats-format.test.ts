import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { platformMap } from '#@/constants/platform.ts'
import { consoleName, formatPlaytime } from '#@/pages/library/profile/stats-format.ts'

await describe('formatting playtime', async () => {
  await it('counts in whole minutes below an hour', () => {
    assert.equal(formatPlaytime(0, 'en'), '0 min')
    assert.equal(formatPlaytime(59, 'en'), '0 min')
    assert.equal(formatPlaytime(60, 'en'), '1 min')
    assert.equal(formatPlaytime(3599, 'en'), '59 min')
  })

  await it('counts in hours, to one decimal, from an hour up', () => {
    assert.equal(formatPlaytime(3600, 'en'), '1 hr')
    assert.equal(formatPlaytime(5400, 'en'), '1.5 hr')
    assert.equal(formatPlaytime(9000, 'en'), '2.5 hr')
  })

  await it('names the units in the reader’s language', () => {
    assert.notEqual(formatPlaytime(60, 'de'), formatPlaytime(60, 'en'))
    assert.notEqual(formatPlaytime(3600, 'ja'), formatPlaytime(3600, 'en'))
  })
})

await describe('naming consoles', async () => {
  await it('translates every console platformMap knows', () => {
    for (const [platform, definition] of Object.entries(platformMap)) {
      assert.equal(
        consoleName(platform, (key) => `t:${key}`),
        `t:${definition.displayNameI18nKey}`,
      )
    }
  })

  await it('passes through the consoles it doesn’t know', () => {
    assert.equal(
      consoleName('not-a-console', (key) => `t:${key}`),
      'not-a-console',
    )
  })
})
