import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sum } from 'es-toolkit'
import {
  convertDownloadedSave,
  convertsDownloadedSave,
  convertUploadedSave,
  getDownloadExtension,
  getSaveDownloads,
  getUploadExtensions,
} from '#@/emulator/save-formats.ts'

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

  await it('keeps a plain save as it is, and makes it into a .dsv for DeSmuME', () => {
    assert.deepEqual(convertUploadedSave(save, melonds), save)
    assert.deepEqual(convertUploadedSave(save, desmume), makeDsvLike(save))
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
    assert.deepEqual(convertUploadedSave(duc, desmume), makeDsvLike(save))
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

const n64 = { core: 'mupen64plus_next', platform: 'n64' }
const n64SaveSize = 0x4_88_00

/** Whether `memory` is erased: every byte 0xff */
function erased(memory: Uint8Array) {
  return memory.every((byte) => byte === 0xff)
}

/** Whether a Controller Pak is formatted: its ID block's sums add up, and its index marks its pages free */
function formattedPak(pak: Uint8Array) {
  const view = new DataView(pak.buffer, pak.byteOffset, pak.byteLength)
  let sum = 0
  for (let at = 32; at < 60; at += 2) {
    sum += view.getUint16(at)
  }
  const sums =
    view.getUint16(60) === sum % 0x1_00_00 &&
    view.getUint16(62) === (0x1_00_00 + 0xff_f2 - (sum % 0x1_00_00)) % 0x1_00_00
  const copies = [96, 128, 192].every((at) =>
    pak.subarray(at, at + 32).every((byte, index) => byte === pak[32 + index]),
  )
  const free = view.getUint16(256 + 10) === 3 && view.getUint16(256 + 254) === 3
  return sums && copies && free && pak.subarray(256, 512).every((byte, index) => byte === pak[512 + index])
}

await describe('Nintendo 64 saves from other emulators', async () => {
  await it("keeps Mupen64Plus-Next's own .srm as it is", () => {
    const srm = memory(n64SaveSize)
    assert.deepEqual(convertUploadedSave(srm, { ...n64, fileName: 'game.srm' }), srm)
  })

  await it('puts each kind of file in its part of a new .srm, with the rest erased and the Controller Paks formatted', () => {
    const cases = [
      { at: 0, fileName: 'game.eep', size: 512 },
      { at: 0, fileName: 'game.eep', size: 2048 },
      { at: 0x8_00, fileName: 'game.mpk', size: 0x80_00 },
      { at: 0x2_08_00, fileName: 'game.sra', size: 0x80_00 },
      { at: 0x2_88_00, fileName: 'GAME.FLA', size: 0x2_00_00 },
    ]
    for (const { at, fileName, size } of cases) {
      const file = memory(size)
      const srm = convertUploadedSave(file, { ...n64, fileName })
      assert.equal(srm?.length, n64SaveSize, fileName)
      assert.deepEqual(srm.slice(at, at + size), file, fileName)
      if (fileName !== 'game.eep') {
        assert.ok(erased(srm.subarray(0, 0x8_00)), `${fileName}: EEPROM erased`)
      }
      for (let pak = fileName === 'game.mpk' ? 1 : 0; pak < 4; pak += 1) {
        assert.ok(
          formattedPak(srm.subarray(0x8_00 + pak * 0x80_00, 0x8_00 + (pak + 1) * 0x80_00)),
          `${fileName}: pak ${pak}`,
        )
      }
    }
  })

  await it("puts a file into the game's current save, leaving its other parts as they were", () => {
    const current = memory(n64SaveSize)
    const eeprom = fileOf(512, 'eeprom')
    const srm = convertUploadedSave(eeprom, { ...n64, current, fileName: 'game.eep' })
    assert.deepEqual(srm?.slice(0, 512), eeprom)
    // The 4 kbit EEPROM leaves the rest of the 16 kbit room erased
    assert.ok(erased(srm.subarray(512, 0x8_00)))
    assert.deepEqual(srm.slice(0x8_00), current.slice(0x8_00))

    const paks = memory(0x2_00_00).toReversed()
    assert.deepEqual(
      convertUploadedSave(paks, { ...n64, current, fileName: 'game.mpk' })?.slice(0x8_00, 0x2_08_00),
      paks,
    )
  })

  await it('takes a file of another kind only when its length says what it is', () => {
    assert.equal(convertUploadedSave(memory(2048), { ...n64, fileName: 'game.sav' })?.length, n64SaveSize)
    assert.equal(convertUploadedSave(memory(0x80_00), { ...n64, fileName: 'game.sav' }), undefined)
    assert.equal(convertUploadedSave(memory(0x2_00_00), { ...n64, fileName: 'game.sav' }), undefined)
  })

  await it("turns away a file whose length isn't its kind's", () => {
    assert.equal(convertUploadedSave(memory(1024), { ...n64, fileName: 'game.eep' }), undefined)
    assert.equal(convertUploadedSave(memory(0x80_00), { ...n64, fileName: 'game.fla' }), undefined)
    assert.equal(convertUploadedSave(memory(0x2_00_00), { ...n64, fileName: 'game.sra' }), undefined)
    assert.equal(convertUploadedSave(memory(0x1_00_00), { ...n64, fileName: 'game.mpk' }), undefined)
  })
})

/** A save as VBA Next writes it before it knows the game's memory: flash room, then EEPROM room, erased */
function vbaNextFile({ eeprom, flash }: { eeprom?: Uint8Array; flash?: Uint8Array }) {
  const file = new Uint8Array(0x2_20_00).fill(0xff)
  if (flash) {
    file.set(flash)
  }
  if (eeprom) {
    file.set(eeprom, 0x2_00_00)
  }
  return file
}

await describe('Game Boy Advance saves from VBA Next', async () => {
  const mgba = { core: 'mgba', platform: 'gba' }
  const vbaNext = { core: 'vba_next', platform: 'gba' }

  await it("takes the cartridge's memory out of VBA Next's file for another emulator", () => {
    const flash = memory(0x2_00_00)
    assert.deepEqual(convertUploadedSave(vbaNextFile({ flash }), mgba), flash)
    const smallFlash = memory(0x1_00_00)
    assert.deepEqual(convertUploadedSave(vbaNextFile({ flash: smallFlash }), mgba), smallFlash)
    const eeprom = memory(0x20_00)
    assert.deepEqual(convertUploadedSave(vbaNextFile({ eeprom }), mgba), eeprom)
    const smallEeprom = memory(512)
    assert.deepEqual(convertUploadedSave(vbaNextFile({ eeprom: smallEeprom }), mgba), smallEeprom)
  })

  await it("gives VBA Next its own file as it is, and other emulators' saves as they are", () => {
    const file = vbaNextFile({ flash: memory(0x1_00_00) })
    assert.deepEqual(convertUploadedSave(file, vbaNext), file)
    const plain = memory(0x1_00_00)
    assert.deepEqual(convertUploadedSave(plain, vbaNext), plain)
    assert.deepEqual(convertUploadedSave(plain, mgba), plain)
  })

  await it("downloads VBA Next's save as the cartridge's memory, named .sav", () => {
    const eeprom = memory(0x20_00)
    assert.deepEqual(convertDownloadedSave(vbaNextFile({ eeprom }), vbaNext), { content: eeprom, extension: 'sav' })
    assert.equal(convertDownloadedSave(memory(0x20_00), vbaNext), undefined)
    assert.equal(convertDownloadedSave(vbaNextFile({ eeprom }), mgba), undefined)
  })
})

await describe('DeSmuME saves', async () => {
  await it('makes a plain save into a .dsv with the footer DeSmuME writes', () => {
    const cases = [
      { addressSize: 1, kind: 1, size: 512 },
      { addressSize: 2, kind: 2, size: 8192 },
      { addressSize: 2, kind: 3, size: 65_536 },
      { addressSize: 2, kind: 4, size: 32_768 },
      { addressSize: 3, kind: 5, size: 262_144 },
      { addressSize: 3, kind: 7, size: 1024 * 1024 },
      { addressSize: 0, kind: 0, size: 2048 },
    ]
    for (const { addressSize, kind, size } of cases) {
      const save = memory(size)
      const dsv = convertUploadedSave(save, desmume)
      assert.ok(dsv, `${size}`)
      assert.equal(dsv.length, size + 122)
      assert.deepEqual(dsv.slice(0, size), save)
      const view = new DataView(dsv.buffer, dsv.byteOffset + size + 82, 24)
      const numbers = [0, 4, 8, 12, 16, 20].map((at) => view.getUint32(at, true))
      assert.deepEqual(numbers, [size, size, kind, addressSize, size, 0], `${size}`)
      // and reads back as the plain save
      assert.deepEqual(convertUploadedSave(dsv, melonds), save)
    }
  })

  await it("makes an Action Replay's .duc into a .dsv for DeSmuME", () => {
    const save = memory(8192)
    const duc = join(fileOf(500, 'ARDS000000000001'), save)
    assert.deepEqual(convertUploadedSave(duc, desmume), makeDsvLike(save))
  })

  await it('downloads a .dsv as the plain save, named .sav', () => {
    const save = memory(8192)
    assert.deepEqual(convertDownloadedSave(makeDsv(save), desmume), { content: save, extension: 'sav' })
    assert.equal(convertDownloadedSave(makeDsv(save), melonds), undefined)
    assert.ok(convertsDownloadedSave(desmume))
    assert.ok(!convertsDownloadedSave(melonds))
  })
})

/** The .dsv DeSmuME writes for a plain save it takes in */
function makeDsvLike(save: Uint8Array) {
  const dsv = makeDsv(save)
  new DataView(dsv.buffer).setUint32(save.length + 82 + 8, 2, true)
  new DataView(dsv.buffer).setUint32(save.length + 82 + 12, 2, true)
  new DataView(dsv.buffer).setUint32(save.length + 82 + 16, save.length, true)
  return dsv
}

/** What each download is for and its file type, with its length */
function summary(downloads: ReturnType<typeof getSaveDownloads>) {
  return downloads.map((download) => `${download.for} .${download.extension} ${download.content.length}`)
}

/** An N64 file uploaded as `fileName`, into `current` when given, as the .srm it's kept as */
function n64Upload(file: Uint8Array<ArrayBuffer>, fileName: string, current?: Uint8Array) {
  const save = convertUploadedSave(file, { ...n64, current, fileName })
  assert.ok(save)
  return save
}

await describe('the kinds of file a save can be downloaded as', async () => {
  await it('offers an N64 save whole, and each part the game has written as its own file', () => {
    const eep = memory(512)
    const withEeprom = n64Upload(eep, 'game.eep')
    const downloads = getSaveDownloads(withEeprom, n64)
    assert.deepEqual(summary(downloads), ['retroarch .srm 296960', 'eeprom .eep 512'])
    assert.deepEqual(downloads[1].content, eep)

    const sra = memory(0x80_00)
    const pak = n64Upload(memory(0x80_00).toReversed(), 'game.mpk').slice(0x8_00, 0x88_00)
    let save = n64Upload(sra, 'game.sra', withEeprom)
    save = n64Upload(pak, 'game.mpk', save)
    assert.deepEqual(summary(getSaveDownloads(save, n64)), [
      'retroarch .srm 296960',
      'eeprom .eep 512',
      'controllerPak .mpk 32768',
      'sram .sra 32768',
    ])
    const fla = memory(0x2_00_00)
    const flashOnly = n64Upload(fla, 'game.fla')
    assert.deepEqual(getSaveDownloads(flashOnly, n64).at(-1), { content: fla, extension: 'fla', for: 'flash' })
  })

  await it('offers a 16 kbit EEPROM whole', () => {
    const eep = memory(2048)
    const save = n64Upload(eep, 'game.eep')
    assert.deepEqual(getSaveDownloads(save, n64)[1], { content: eep, extension: 'eep', for: 'eeprom' })
  })

  await it('offers no choice for an N64 save with nothing written, nor for a file that is no .srm', () => {
    const blank = n64Upload(new Uint8Array(512).fill(0xff), 'game.eep')
    assert.deepEqual(getSaveDownloads(blank, n64), [])
    assert.deepEqual(getSaveDownloads(memory(512), n64), [])
  })

  await it('offers a DS save plain or as a .dsv, whichever emulator keeps it', () => {
    const save = memory(8192)
    const forMelonds = getSaveDownloads(save, melonds)
    assert.deepEqual(summary(forMelonds), ['most .sav 8192', 'desmume .dsv 8314'])
    assert.deepEqual(forMelonds[0].content, save)
    assert.deepEqual(convertUploadedSave(forMelonds[1].content as Uint8Array<ArrayBuffer>, melonds), save)

    const dsv = makeDsv(save)
    const forDesmume = getSaveDownloads(dsv, desmume)
    assert.deepEqual(summary(forDesmume), ['most .sav 8192', 'desmume .dsv 8314'])
    assert.deepEqual(forDesmume[0].content, save)
    assert.deepEqual(forDesmume[1].content, dsv)
  })

  await it('offers no choice for other consoles', () => {
    assert.deepEqual(getSaveDownloads(memory(8192), { core: 'mgba', platform: 'gba' }), [])
    assert.deepEqual(getSaveDownloads(makeCard(), playstation), [])
  })
})
