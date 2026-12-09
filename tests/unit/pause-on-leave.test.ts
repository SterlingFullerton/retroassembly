import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { defaultPreference } from '#@/constants/preference.ts'

await describe('pausing when the player leaves a game', async () => {
  await it('is on unless the player turns it off', () => {
    assert.equal(defaultPreference.emulator.pauseOnLeave, true)
  })
})
