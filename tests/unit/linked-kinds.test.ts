import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getLinkedKind, getLinkedKindOfCore } from '../../src/emulator/linked-ds/kinds.ts'

await describe('linked consoles', async () => {
  await it('links DS games by four and Game Boy games by two, each with an emulator of its own', () => {
    assert.equal(getLinkedKind('nds')?.core, 'melondsds')
    assert.equal(getLinkedKind('nds')?.maxConsoles, 4)
    for (const platform of ['gb', 'gbc']) {
      assert.equal(getLinkedKind(platform)?.core, 'gambattelink')
      assert.equal(getLinkedKind(platform)?.maxConsoles, 2)
    }
    assert.equal(getLinkedKind('gba'), undefined)
    assert.equal(getLinkedKindOfCore('gambattelink'), getLinkedKind('gb'))
    assert.equal(getLinkedKindOfCore('mgba'), undefined)
  })

  await it("answers a Game Boy's bytes as they arrive, a DS's packets at its frames", () => {
    assert.equal(getLinkedKind('gb')?.eager, true)
    assert.equal(getLinkedKind('nds')?.eager, false)
  })

  await it("keeps a Game Boy save as Gambatte's, and as the player's own emulator's with its clock", () => {
    const save = getLinkedKind('gb')?.save
    assert.ok(save)
    assert.equal(save.core, 'gambatte')
    assert.equal(save.type, 'srm')
    assert.ok(save.likeCores.has('mgba'))
    assert.ok(!save.likeCores.has('gambatte'))
    const cartridge = new Uint8Array([1, 2, 3, 4])
    // mGBA's save: the cartridge's memory, then its clock
    const theirs = new Uint8Array([9, 9, 9, 9, 7, 7])
    assert.deepEqual(save.fromLike(theirs), theirs)
    assert.deepEqual(save.toLike(cartridge, theirs), new Uint8Array([1, 2, 3, 4, 7, 7]))
    assert.deepEqual(save.toLike(cartridge, new Uint8Array([9, 9, 9, 9])), cartridge)
  })

  await it("keeps a DS save as melonDS's, and as a DeSmuME .dsv only for a save of the same length", () => {
    const save = getLinkedKind('nds')?.save
    assert.ok(save)
    assert.equal(save.core, 'melonds')
    assert.equal(save.likeType, 'dsv')
    assert.equal(save.fromLike(new Uint8Array([1, 2, 3])), undefined)
  })
})
