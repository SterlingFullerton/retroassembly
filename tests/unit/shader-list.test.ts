import assert from 'node:assert/strict'
import { beforeEach, it } from 'node:test'
import { keepShaderList, loadShaderList } from '#@/emulator/shader-list.ts'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => store.set(key, value),
  },
})

beforeEach(() => store.clear())

const keys = {
  path: '/home/web_user/retroarch/userdata/system/Mupen64plus/shaders/GLideN64.962cd28c.GLES.keys',
  text: '0x00000005\n0x00000001\n0x38119623ff2fffff\n',
}

await it("keeps a game's list of shaders for its next start, per game", () => {
  assert.deepEqual(loadShaderList('roms/n64/a.z64'), [])
  keepShaderList('roms/n64/a.z64', [keys])
  assert.deepEqual(loadShaderList('roms/n64/a.z64'), [keys])
  assert.deepEqual(loadShaderList('roms/n64/b.z64'), [])
})

await it('keeps nothing in place of a list when the emulator has written none', () => {
  keepShaderList('roms/n64/a.z64', [keys])
  keepShaderList('roms/n64/a.z64', [])
  assert.deepEqual(loadShaderList('roms/n64/a.z64'), [keys])
})

await it('gives back only lists of shaders, whatever else is kept', () => {
  store.set('retroassembly-shaders:roms/n64/a.z64', JSON.stringify([{ path: '/etc/passwd', text: 'x' }, keys, 3]))
  assert.deepEqual(loadShaderList('roms/n64/a.z64'), [keys])
  store.set('retroassembly-shaders:roms/n64/b.z64', 'not json')
  assert.deepEqual(loadShaderList('roms/n64/b.z64'), [])
})
