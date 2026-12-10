import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sum } from 'es-toolkit'
import { convertUploadedSave, getDownloadExtension, getUploadExtensions } from '#@/emulator/save-formats.ts'

const encoder = new TextEncoder()

function join(...parts: Uint8Array[]) {
  const joined = new Uint8Array(sum(parts.map((part) => part.length)))
  let at = 0
  for (const part of parts) {
    joined.set(part, at)
    at += part.length
  }
  return joined
}

/** `size` bytes that begin with `start` */
function fileOf(size: number, start: Uint8Array | string = '') {
  const file = new Uint8Array(size)
  file.set(typeof start === 'string' ? encoder.encode(start) : start)
  return file
}

/** A cartridge's save memory of `size` bytes, no two neighbours alike */
function memory(size: number) {
  return Uint8Array.from({ length: size }, (_, index) => (index * 7 + 1) % 251)
}

// A DeSmuME .dsv: the save, then the footer's text, its six numbers (the save's length first) and its mark
function makeDsv(save: Uint8Array) {
  const numbers = new Uint8Array(24)
  new DataView(numbers.buffer).setUint32(0, save.length, true)
  new DataView(numbers.buffer).setUint32(4, save.length, true)
  return join(
    save,
    encoder.encode('|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:'),
    numbers,
    encoder.encode('|-DESMUME SAVE-|'),
  )
}

// A PlayStation memory card: 128 KB, its first block's first frame beginning "MC"
function makeCard() {
  const card = memory(128 * 1024)
  card.set(encoder.encode('MC'))
  return card
}

const melonds = { core: 'melonds', platform: 'nds' }
const desmume = { core: 'desmume', platform: 'nds' }
const playstation = { core: 'pcsx_rearmed', platform: 'psx' }

await describe('DS saves from other emulators', async () => {
  const save = memory(8192)

  await it('keeps a plain save as it is', () => {
    assert.deepEqual(convertUploadedSave(save, melonds), save)
    assert.deepEqual(convertUploadedSave(save, desmume), save)
  })

  await it("takes the plain save out of DeSmuME's .dsv for melonDS, and leaves it whole for DeSmuME", () => {
    const dsv = makeDsv(save)
    assert.equal(dsv.length, save.length + 122)
    assert.deepEqual(convertUploadedSave(dsv, melonds), save)
    assert.deepEqual(convertUploadedSave(dsv, { core: 'melondsds', platform: 'nds' }), save)
    assert.deepEqual(convertUploadedSave(dsv, desmume), dsv)
    assert.deepEqual(convertUploadedSave(dsv, { core: 'desmume2015', platform: 'nds' }), dsv)
  })

  await it("takes the plain save out of an Action Replay's .duc, after its 500 byte header", () => {
    const duc = join(fileOf(500, 'ARDS000000000001'), save)
    assert.deepEqual(convertUploadedSave(duc, melonds), save)
    assert.deepEqual(convertUploadedSave(duc, desmume), save)
    assert.equal(convertUploadedSave(fileOf(500, 'ARDS000000000001'), melonds), undefined)
  })

  await it('turns away a file that is no DS save', () => {
    assert.equal(convertUploadedSave(memory(8192 + 16), melonds), undefined)
    assert.equal(convertUploadedSave(memory(256), melonds), undefined)
    assert.equal(convertUploadedSave(fileOf(8192, 'NocashGbaBackupMediaSavDataFile'), melonds), undefined)
    assert.equal(convertUploadedSave(new Uint8Array(), melonds), undefined)
  })

  await it('turns away a .dsv whose footer is cut short or says a length it has not', () => {
    const dsv = makeDsv(save)
    new DataView(dsv.buffer).setUint32(save.length + 82, save.length * 2, true)
    assert.equal(convertUploadedSave(dsv, melonds), undefined)
    assert.equal(convertUploadedSave(dsv, desmume), undefined)
    assert.equal(convertUploadedSave(join(save, encoder.encode('|-DESMUME SAVE-|')), melonds), undefined)
  })
})

await describe('PlayStation memory cards from other emulators', async () => {
  const card = makeCard()

  await it('keeps a bare memory card as it is', () => {
    assert.deepEqual(convertUploadedSave(card, playstation), card)
  })

  await it("takes the card out of a DexDrive's .gme, after its 3904 byte header", () => {
    const gme = join(fileOf(3904, '123-456-STD'), card)
    assert.equal(gme.length, 134_976)
    assert.deepEqual(convertUploadedSave(gme, playstation), card)
  })

  await it("takes the card out of Connectix VGS's .vgs, after its 64 byte header", () => {
    const vgs = join(fileOf(64, 'VgsM'), card)
    assert.equal(vgs.length, 131_136)
    assert.deepEqual(convertUploadedSave(vgs, playstation), card)
  })

  await it("takes the card out of a PSP's .VMP, after its 128 byte header", () => {
    const vmp = join(fileOf(128, new Uint8Array([0x00, 0x50, 0x4d, 0x56, 0x80])), card)
    assert.equal(vmp.length, 131_200)
    assert.deepEqual(convertUploadedSave(vmp, playstation), card)
  })

  await it('turns away a file that is no whole memory card', () => {
    assert.equal(convertUploadedSave(memory(128 * 1024), playstation), undefined)
    assert.equal(convertUploadedSave(card.slice(0, 8192), playstation), undefined)
    assert.equal(convertUploadedSave(join(card, card), playstation), undefined)
    assert.equal(convertUploadedSave(join(fileOf(3904, '123-456-STD'), card.slice(1)), playstation), undefined)
    assert.equal(convertUploadedSave(join(fileOf(64, 'VgsM'), memory(128 * 1024)), playstation), undefined)
  })
})

await describe("other consoles' saves", async () => {
  const snes = { core: 'snes9x', platform: 'snes' }

  await it("keeps a cartridge's memory as it is, whatever its length", () => {
    for (const size of [1, 2048, 8192 + 48, 296_960]) {
      const save = memory(size)
      assert.deepEqual(convertUploadedSave(save, snes), save)
    }
  })

  await it('turns away an empty file, a zip and a save file of a DS emulator', () => {
    assert.equal(convertUploadedSave(new Uint8Array(), snes), undefined)
    assert.equal(convertUploadedSave(fileOf(4096, new Uint8Array([0x50, 0x4b, 0x03, 0x04])), snes), undefined)
    assert.equal(convertUploadedSave(makeDsv(memory(8192)), snes), undefined)
    assert.equal(convertUploadedSave(fileOf(8192, 'NocashGbaBackupMediaSavDataFile'), snes), undefined)
  })
})

await describe('save file names', async () => {
  await it("offers each console's own kinds of file besides the common ones", () => {
    assert.deepEqual(getUploadExtensions('snes'), ['.srm', '.sav'])
    assert.deepEqual(getUploadExtensions('nds'), ['.srm', '.sav', '.dsv', '.duc'])
    for (const extension of ['.srm', '.mcr', '.mcd', '.gme', '.vgs', '.vmp']) {
      assert.ok(getUploadExtensions('psx').includes(extension))
    }
  })

  await it('names a downloaded PlayStation memory card .mcr, and leaves other saves as they are kept', () => {
    assert.equal(getDownloadExtension('psx', 'srm'), 'mcr')
    assert.equal(getDownloadExtension('nds', 'dsv'), 'dsv')
    assert.equal(getDownloadExtension('snes', 'srm'), 'srm')
  })
})
