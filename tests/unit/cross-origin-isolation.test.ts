import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  getLinkedThreadedConsoles,
  isSentCrossOriginIsolated,
  needsCrossOriginIsolation,
} from '#@/utils/isomorphic/cross-origin-isolation.ts'

await describe('which pages are cross-origin isolated', async () => {
  await it('needs it for a threaded console’s page, settings and games, and no other', () => {
    for (const pathname of [
      '/library/platform/psp',
      '/library/platform/psp/rom/Game.iso',
      '/library/settings/consoles/psp',
    ]) {
      assert.equal(needsCrossOriginIsolation(pathname), true, pathname)
    }
    for (const pathname of [
      '/library',
      '/library/platform/nds/rom/Game.nds',
      '/library/platform/gba',
      '/library/roms',
    ]) {
      assert.equal(needsCrossOriginIsolation(pathname), false, pathname)
    }
  })

  await it('sends it for the DS’s pages too, only where linked games are offered', () => {
    assert.deepEqual(getLinkedThreadedConsoles(), ['nds'])
    for (const pathname of ['/library/platform/nds', '/library/platform/nds/rom/Mario%20Kart%20DS.nds']) {
      assert.equal(isSentCrossOriginIsolated(pathname, true), true, pathname)
      assert.equal(isSentCrossOriginIsolated(pathname, false), false, pathname)
    }
    assert.equal(isSentCrossOriginIsolated('/library/platform/psp/rom/Game.iso', false), true)
    assert.equal(isSentCrossOriginIsolated('/library/platform/gba/rom/Game.gba', true), false)
    assert.equal(isSentCrossOriginIsolated('/library', true), false)
  })
})
