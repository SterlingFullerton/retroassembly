import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  bindPadButton,
  getMappingValue,
  getPadButtonName,
  getPersistentMapping,
  getShortcutOptions,
  getUnmappedButtons,
  isPlainPlace,
  readPadLevels,
  setShortcut,
} from '#@/input/gamepad-mapping.ts'

const mapping = {
  $fast_forward: 'Select + R2',
  $pause: 'L1 + R1',
  $rewind: 'Select + L2',
  input_enable_hotkey_btn: '8',
  input_hold_fast_forward_btn: '7',
  input_player1_a_btn: '1',
  input_player1_b_btn: '0',
  input_player1_l2_btn: '6',
  input_player1_r2_btn: '7',
  input_player1_select_btn: '8',
  input_rewind_btn: '6',
}

function button(value: number, pressed = value > 0.5) {
  return { pressed, value }
}

await describe('a controller’s buttons in Settings', async () => {
  await it('are named as on a standard controller, the four under the thumb by where they are', () => {
    assert.deepEqual(getPadButtonName('4', true), { name: 'L1' })
    assert.deepEqual(getPadButtonName(13, true), { name: '↓' })
    assert.equal(getPadButtonName('0', true).face, 'bottom')
    assert.equal(getPadButtonName('1', true).face, 'right')
  })

  await it('are shown by number on a controller the browser doesn’t know, or past the standard ones', () => {
    assert.deepEqual(getPadButtonName('4', false), { name: '4' })
    assert.deepEqual(getPadButtonName('21', true), { name: '21' })
    assert.deepEqual(getPadButtonName('', true), { name: '' })
  })

  await it('are saved without what’s worked out from the shortcuts', () => {
    const saved = getPersistentMapping(mapping)
    assert.equal('input_rewind_btn' in saved, false)
    assert.equal('input_enable_hotkey_btn' in saved, false)
    assert.equal('input_hold_fast_forward_btn' in saved, false)
    assert.equal(saved.input_player1_a_btn, '1')
  })

  await it('take a button from whatever else was on it', () => {
    const changed = bindPadButton(mapping, 'input_player1_a_btn', 0)
    assert.equal(changed.input_player1_a_btn, '0')
    assert.equal(changed.input_player1_b_btn, null)
    assert.equal(changed.input_player1_l2_btn, '6')
    assert.equal(changed.$pause, 'L1 + R1')
    assert.equal('input_rewind_btn' in changed, false)
  })

  await it('keep the rest when a button is given its own again', () => {
    assert.deepEqual(bindPadButton(mapping, 'input_player1_a_btn', 1), getPersistentMapping(mapping))
  })

  await it('list the buttons no row is on, to be tested apart', () => {
    assert.deepEqual(getUnmappedButtons(mapping, 10), [2, 3, 4, 5, 9])
    assert.deepEqual(getUnmappedButtons(mapping, 0), [])
  })
})

await describe('a controller’s shortcuts in Settings', async () => {
  await it('show the prefix, and each key with it', () => {
    assert.equal(getMappingValue(mapping, '$fast_forward', 'prefix'), 'Select')
    assert.equal(getMappingValue(mapping, '$fast_forward', 'key'), 'Select + R2')
    assert.equal(getMappingValue(mapping, '$rewind', 'key'), 'Select + L2')
    assert.equal(getMappingValue(mapping, '$pause'), 'L1 + R1')
    assert.equal(getMappingValue(mapping, 'input_player1_x_btn'), '')
    assert.deepEqual(getShortcutOptions(mapping, { options: ['R1', 'R2'], shortcutPart: 'key' }), [
      'Select + R1',
      'Select + R2',
    ])
    assert.deepEqual(getShortcutOptions(mapping, { options: ['', 'Select'], shortcutPart: 'prefix' }), ['', 'Select'])
  })

  await it('share one prefix between rewind and fast-forward', () => {
    const none = setShortcut(mapping, { name: '$fast_forward', shortcutPart: 'prefix', value: '' })
    assert.equal(none.$fast_forward, 'R2')
    assert.equal(none.$rewind, 'L2')
    const key = setShortcut(mapping, { name: '$rewind', shortcutPart: 'key', value: 'Select + L1' })
    assert.equal(key.$rewind, 'Select + L1')
    assert.equal(key.$fast_forward, 'Select + R2')
    assert.equal(setShortcut(mapping, { name: '$pause', value: 'L3 + R3' }).$pause, 'L3 + R3')
  })
})

await describe('a controller’s buttons and sticks as tested', async () => {
  await it('say how far a trigger is pulled, in steps', () => {
    const { buttons } = readPadLevels({ axes: [], buttons: [button(0), button(0.33), button(0.62), button(1)] })
    assert.deepEqual(buttons, [0, 0.35, 0.6, 1])
  })

  await it('count a button that only says it’s pressed as all the way', () => {
    assert.deepEqual(readPadLevels({ axes: [], buttons: [button(0, true), button(Number.NaN, true)] }).buttons, [1, 1])
  })

  await it('keep a resting stick still, and a pushed one within its edges', () => {
    const { axes } = readPadLevels({ axes: [0.012, -0.02, 1.2, -0.48, Number.NaN], buttons: [] })
    assert.deepEqual(
      axes.map((axis) => axis + 0),
      [0, 0, 1, -0.5, 0],
    )
  })
})

await describe('a place on the drawn controller', async () => {
  await it('needs nothing written where its position says what it is', () => {
    assert.equal(isPlainPlace('b', '0', true), true)
    assert.equal(isPlainPlace('l3', 10, true), true)
  })

  await it('says its button once given another, on a controller the browser doesn’t know, or where position isn’t enough', () => {
    assert.equal(isPlainPlace('b', '1', true), false)
    assert.equal(isPlainPlace('b', '0', false), false)
    assert.equal(isPlainPlace('l1', '4', true), false)
    assert.equal(isPlainPlace('a', '', true), false)
  })
})
