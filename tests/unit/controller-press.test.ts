import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  type ControllerPress,
  offControllerPress,
  onControllerPress,
  takeControllerPress,
} from '#@/pages/library/utils/spatial-navigation.ts'

await describe('a controller’s presses, for what’s open over the page', async () => {
  afterEach(offControllerPress)

  await it('leaves a press to the page with nothing open to take it', () => {
    assert.equal(takeControllerPress('confirm'), false)
    assert.equal(takeControllerPress('left'), false)
  })

  await it('gives each press to what’s open, which says whether it took it', () => {
    const pressed: ControllerPress[] = []
    onControllerPress((press) => {
      pressed.push(press)
      return press !== 'confirm'
    })
    assert.equal(takeControllerPress('left'), true)
    assert.equal(takeControllerPress('confirm'), false)
    assert.deepEqual(pressed, ['left', 'confirm'])
  })

  await it('goes back to the page once what was open has closed', () => {
    onControllerPress(() => true)
    offControllerPress()
    assert.equal(takeControllerPress('confirm'), false)
  })

  await it('leaves the press to the page where taking it failed', () => {
    onControllerPress(() => {
      throw new Error('gone')
    })
    assert.equal(takeControllerPress('confirm'), false)
  })
})
