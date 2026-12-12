import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { guestLooks, guestLookStyle, isGuestLook, isOwnSize, pictureSize } from '#@/emulator/guest-look.ts'

await describe('guest looks', async () => {
  await it('a console without a size of its own draws the common one', () => {
    assert.deepEqual(pictureSize('n64'), { height: 240, width: 320 })
    assert.deepEqual(pictureSize(undefined), { height: 240, width: 320 })
    assert.deepEqual(pictureSize('gba'), { height: 160, width: 240 })
  })

  await it('scanlines repeat once for each of the game lines', () => {
    assert.equal(guestLookStyle('scanlines', 'gb')?.backgroundSize, `100% ${100 / 144}%`)
  })

  await it('a grid repeats for each game pixel down and across', () => {
    assert.equal(guestLookStyle('lcd', 'gb')?.backgroundSize, `100% ${100 / 144}%, ${100 / 160}% 100%`)
  })

  await it('off lays nothing over the picture', () => {
    assert.equal(guestLookStyle('off', 'snes'), undefined)
  })

  await it('only the looks offered are looks', () => {
    for (const look of guestLooks) {
      assert.ok(isGuestLook(look))
    }
    assert.ok(!isGuestLook('blur'))
  })
})

await describe('a picture shown with sharp pixels', async () => {
  await it('is one sent at the game’s own size, as a linked DS console sends it', () => {
    assert.equal(isOwnSize(384, 'nds'), true)
    assert.equal(isOwnSize(240, 'nes'), true)
  })

  await it('isn’t one sent larger, already scaled, or none yet', () => {
    assert.equal(isOwnSize(720, 'nds'), false)
    assert.equal(isOwnSize(720, 'snes'), false)
    assert.equal(isOwnSize(0, 'nds'), false)
  })
})
