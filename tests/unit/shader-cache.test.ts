import assert from 'node:assert/strict'
import { beforeEach, it } from 'node:test'
import { keepShaderCache, loadShaderCache } from '#@/emulator/shader-cache.ts'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => store.set(key, value),
  },
})

beforeEach(() => store.clear())

const keysPath = '/home/web_user/retroarch/userdata/system/Mupen64plus/shaders/GLideN64.962cd28c.GLES.keys'
const keysText = '0x00000005\n0x00000001\n0x38119623ff2fffff\n'
const keys = { content: new TextEncoder().encode(keysText), path: keysPath }
// A PSP cache is binary, every byte value among it
const psp = {
  content: Uint8Array.from({ length: 300 }, (_, index) => index % 256),
  path: '/home/web_user/retroarch/userdata/saves/PPSSPP/PSP/SYSTEM/CACHE/ULUS10041.glshadercache',
}

await it("keeps a game's shader cache for its next start, per game, text or binary", () => {
  assert.deepEqual(loadShaderCache('roms/n64/a.z64'), [])
  keepShaderCache('roms/n64/a.z64', [keys])
  keepShaderCache('roms/psp/b.iso', [psp])
  assert.deepEqual(loadShaderCache('roms/n64/a.z64'), [keys])
  assert.deepEqual(loadShaderCache('roms/psp/b.iso'), [psp])
  assert.deepEqual(loadShaderCache('roms/n64/c.z64'), [])
})

await it('keeps nothing in place of a cache when the emulator has written none', () => {
  keepShaderCache('roms/n64/a.z64', [keys])
  keepShaderCache('roms/n64/a.z64', [])
  assert.deepEqual(loadShaderCache('roms/n64/a.z64'), [keys])
})

await it('reads a list kept as text, as the N64 lists were at first', () => {
  store.set('retroassembly-shaders:roms/n64/a.z64', JSON.stringify([{ path: keysPath, text: keysText }]))
  assert.deepEqual(loadShaderCache('roms/n64/a.z64'), [keys])
})

await it('gives back nothing for what isn’t a kept cache', () => {
  store.set('retroassembly-shaders:roms/n64/a.z64', JSON.stringify([{ path: 3 }, 'x', null]))
  assert.deepEqual(loadShaderCache('roms/n64/a.z64'), [])
  store.set('retroassembly-shaders:roms/n64/b.z64', 'not json')
  assert.deepEqual(loadShaderCache('roms/n64/b.z64'), [])
})
