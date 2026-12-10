import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Nostalgist } from 'nostalgist'
import { byPlayer, readGamepadsByPlayer } from '#@/emulator/adapter.ts'
import { chooseController, getChosenController, pickPlayerOne } from '#@/utils/client/gamepad.ts'

function pad(index: number, id: string, connected = true) {
  return { axes: [], buttons: [], connected, id, index, mapping: 'standard', timestamp: 0 } as unknown as Gamepad
}

const a = pad(0, 'Pad A')
const b = pad(1, 'Pad B')

await describe('player 1’s controller', async () => {
  await it('is the first connected one when none is chosen', () => {
    chooseController(undefined)
    assert.equal(pickPlayerOne([a, b]), a)
    assert.equal(pickPlayerOne([null, b]), b)
    assert.equal(pickPlayerOne([pad(0, 'Pad A', false), b]), b)
    assert.equal(pickPlayerOne([]), undefined)
  })

  await it('is the chosen one while it’s connected, and the first connected while it isn’t', () => {
    chooseController(b)
    assert.deepEqual(getChosenController(), { id: 'Pad B', index: 1, mapping: 'standard' })
    assert.equal(pickPlayerOne([a, b]), b)
    assert.equal(pickPlayerOne([a, null]), a)
    // Known by its name, so it's found again under another number
    const bLater = pad(3, 'Pad B')
    assert.equal(pickPlayerOne([a, null, null, bLater]), bLater)
    chooseController(undefined)
  })

  await it('is told from another of its kind by its number, while that holds', () => {
    const first = pad(0, 'Same pad')
    const second = pad(1, 'Same pad')
    chooseController(second)
    assert.equal(pickPlayerOne([first, second]), second)
    assert.equal(pickPlayerOne([first, null]), first)
    chooseController(undefined)
  })

  await it('is read by the emulator as player 1, swapping places with the one listed first, when there is one', () => {
    const c = pad(2, 'Pad C')
    chooseController(c)
    assert.deepEqual(byPlayer([a, b, c]), [c, b, a])
    // Not into a place the emulator was never told a controller is in
    assert.deepEqual(byPlayer([null, b, c]), [null, b, c])
    chooseController(a)
    assert.deepEqual(byPlayer([a, b, c]), [a, b, c])
    chooseController(undefined)
    assert.deepEqual(byPlayer([null, b]), [null, b])
    assert.deepEqual(byPlayer(null), [])
  })

  await it('is read as player 1 by any game, not only those with on-screen controls or played together', () => {
    const JSEvents: { lastGamepadState?: unknown } = {}
    const emulator = { getEmscripten: () => ({ JSEvents }) } as unknown as Nostalgist
    readGamepadsByPlayer(emulator)
    const c = pad(2, 'Pad C')
    chooseController(c)
    // What the emulator stores from navigator.getGamepads() each frame, and then reads
    JSEvents.lastGamepadState = [a, b, c]
    assert.deepEqual(JSEvents.lastGamepadState, [c, b, a])
    chooseController(undefined)
    JSEvents.lastGamepadState = [a, b, c]
    assert.deepEqual(JSEvents.lastGamepadState, [a, b, c])
  })
})
