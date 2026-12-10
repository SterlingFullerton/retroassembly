import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { resolveConsole } from '../../src/consoles/registry.ts'
import { getLinkedKind, getLinkedKindOfCore, getLinkedRetroarchConfig } from '../../src/emulator/linked-ds/kinds.ts'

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

  await it("draws every linked DS with both screens, one over the other, whatever the host's own layout", () => {
    const kind = getLinkedKind('nds')
    assert.ok(kind)
    // The host's console is given their own options with the linked ones over them (see use-emulator.ts)
    const own = {
      melonds_number_of_screen_layouts: '1',
      melonds_screen_gap: '64',
      melonds_screen_layout1: 'left-right',
    }
    const options: Record<string, string> = { ...own, ...kind.coreOptions }
    assert.equal(options.melonds_screen_layout1, 'top-bottom')
    assert.equal(options.melonds_screen_gap, '0')
    assert.equal(options.melonds_number_of_screen_layouts, '1')
    // The frame each console is drawn in: two screens of 256 by 192
    assert.deepEqual(kind.screen, { height: 384, width: 256 })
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

  await it('never runs a linked console ahead, rewinds it or runs it fast, whatever its emulator would be given', () => {
    for (const platform of ['gb', 'gbc', 'nds']) {
      const kind = getLinkedKind(platform)
      assert.ok(kind)
      // What the player's own settings may give the emulator, which the linked settings go over
      const own = { rewind_enable: true, run_ahead_enabled: resolveConsole(platform, kind.core).launch.runAhead }
      for (const id of [0, 1, 3]) {
        const config = { ...own, ...getLinkedRetroarchConfig(id) }
        assert.equal(config.run_ahead_enabled, false, `${platform} console ${id} runs ahead`)
        assert.equal(config.rewind_enable, false, `${platform} console ${id} rewinds`)
        assert.equal(config.input_hold_fast_forward, 'nul')
        assert.equal(config.input_toggle_fast_forward, 'nul')
        assert.equal(config.netplay_nickname, `Player${id + 1}`)
      }
    }
    // The Game Boy's linked emulator isn't heavy, so alone it would run ahead: the linked settings are what stop it
    assert.equal(resolveConsole('gb', 'gambattelink').launch.runAhead, true)
  })
})
