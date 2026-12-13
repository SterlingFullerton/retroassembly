// A game's own save as other emulators and devices keep it, made into the file this app's emulator reads. A DS save is
// the cartridge's memory (melonDS's .sav), which DeSmuME follows with a footer (.dsv) and an Action Replay DS precedes
// with a header (.duc). A PlayStation save is a 128 KB memory card, which PCSX ReARMed keeps bare as its .srm, as the
// .mcr and .mcd of other emulators are; a DexDrive (.gme), Connectix VGS (.vgs) and a PSP (.VMP) put a header before it.
// A Nintendo 64 save is one file for Mupen64Plus-Next and several for others (see n64-save.ts). A Game Boy Advance save
// is the cartridge's memory, which VBA Next keeps in a larger file of its own

import { desmumeCores, dsvOf, saveFromDsv } from './linked-ds/ds-save.ts'
import { convertN64Save, n64SaveParts } from './n64-save.ts'

const encoder = new TextEncoder()

function startsWith(content: Uint8Array, mark: Uint8Array) {
  return content.length >= mark.length && mark.every((byte, index) => content[index] === byte)
}

function endsWith(content: Uint8Array, mark: Uint8Array) {
  const at = content.length - mark.length
  return at >= 0 && mark.every((byte, index) => content[at + index] === byte)
}

const zipMark = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
const desmumeMark = encoder.encode('|-DESMUME SAVE-|')
// No$GBA's own save file, whose save may be compressed: not read here
const nocashMark = encoder.encode('NocashGbaBackupMediaSavDataFile')

const ducMark = encoder.encode('ARDS000000000001')
const ducHeaderSize = 500

const smallestDsSave = 512
const largestDsSave = 64 * 1024 * 1024

/** Whether a bare file is as long as a DS cartridge's save memory can be: a power of two, from 512 bytes */
function isDsSaveSize(size: number) {
  return size >= smallestDsSave && size <= largestDsSave && Number.isInteger(Math.log2(size))
}

/** The cartridge's memory in a DS save of any kind read here, or none when the file isn't one */
function plainDsSave(content: Uint8Array<ArrayBuffer>) {
  if (startsWith(content, nocashMark)) {
    return
  }
  if (endsWith(content, desmumeMark)) {
    return saveFromDsv(content)
  }
  if (startsWith(content, ducMark)) {
    return content.length > ducHeaderSize ? content.slice(ducHeaderSize) : undefined
  }
  return isDsSaveSize(content.length) ? content : undefined
}

function convertDsSave(content: Uint8Array<ArrayBuffer>, core: string) {
  if (!desmumeCores.has(core)) {
    return plainDsSave(content)
  }
  // DeSmuME is given its own .dsv as it is, and any other save made into one
  if (endsWith(content, desmumeMark)) {
    return saveFromDsv(content) ? content : undefined
  }
  const save = plainDsSave(content)
  return save ? dsvOf(save) : undefined
}

// VBA Next keeps a Game Boy Advance save in room for the largest flash memory with an EEPROM after it, and writes the
// whole room out until it has seen which the game has (libretro/libretro.c in vba-next). It finds the save in a plain
// one by itself
const vbaNextFlashSize = 0x2_00_00
const vbaNextSaveSize = vbaNextFlashSize + 0x20_00
const smallFlashSize = 0x1_00_00
const smallEepromSize = 512

function isErased(memory: Uint8Array) {
  return memory.every((byte) => byte === 0xff)
}

/** The cartridge's memory in a save as VBA Next writes it, or none when the file isn't one */
function gbaSaveFromVbaNext(content: Uint8Array) {
  if (content.length !== vbaNextSaveSize) {
    return
  }
  const flash = content.subarray(0, vbaNextFlashSize)
  const eeprom = content.subarray(vbaNextFlashSize)
  if (isErased(flash) && !isErased(eeprom)) {
    return isErased(eeprom.subarray(smallEepromSize)) ? eeprom.slice(0, smallEepromSize) : new Uint8Array(eeprom)
  }
  return isErased(flash.subarray(smallFlashSize)) ? flash.slice(0, smallFlashSize) : new Uint8Array(flash)
}

const memoryCardSize = 128 * 1024
const memoryCardMark = encoder.encode('MC')
// The headers a memory card's file may begin with, by their first bytes
const memoryCardHeaders = [
  { mark: encoder.encode('123-456-STD'), size: 3904 },
  { mark: encoder.encode('VgsM'), size: 64 },
  { mark: new Uint8Array([0x00, 0x50, 0x4d, 0x56]), size: 128 },
]

/** The bare memory card in a PlayStation save file, or none when the file isn't a whole card */
function convertMemoryCard(content: Uint8Array<ArrayBuffer>) {
  const header = memoryCardHeaders.find(({ mark }) => startsWith(content, mark))
  const card = header ? content.slice(header.size) : content
  return card.length === memoryCardSize && startsWith(card, memoryCardMark) ? card : undefined
}

/**
 * A save file picked for a game of console `platform`, as the emulator `core` reads it: the same bytes when they
 * already are, or none when the file isn't a save the emulator can use
 */
export function convertUploadedSave(
  content: Uint8Array<ArrayBuffer>,
  {
    core,
    current,
    fileName = '',
    platform,
  }: {
    core: string
    /** The game's save as it is now, which a Nintendo 64 file is put into */
    current?: Uint8Array
    fileName?: string
    platform: string
  },
) {
  if (content.length === 0) {
    return
  }
  if (platform === 'nds') {
    return convertDsSave(content, core)
  }
  if (platform === 'psx') {
    return convertMemoryCard(content)
  }
  if (platform === 'n64') {
    return convertN64Save(content, fileName, current)
  }
  if (platform === 'gba' && core !== 'vba_next') {
    const save = gbaSaveFromVbaNext(content)
    if (save) {
      return save
    }
  }
  // Another console's save is its cartridge's memory, with nothing to tell it by: only files that are plainly
  // something else are turned away
  const foreign = [zipMark, nocashMark].some((mark) => startsWith(content, mark)) || endsWith(content, desmumeMark)
  return foreign ? undefined : content
}

const commonExtensions = ['.srm', '.sav']
const extensionsByPlatform: Partial<Record<string, string[]>> = {
  n64: [...commonExtensions, '.eep', '.mpk', '.sra', '.fla'],
  nds: [...commonExtensions, '.dsv', '.duc'],
  psx: [...commonExtensions, '.mcr', '.mcd', '.mc', '.mem', '.gme', '.vgs', '.vmp'],
}

/** The kinds of file a save of console `platform` may be picked as */
export function getUploadExtensions(platform: string) {
  return extensionsByPlatform[platform] ?? commonExtensions
}

/**
 * What a downloaded save's file is named as, kept as `extension`: a PlayStation memory card as .mcr, which other
 * emulators open and RetroArch's .srm is, byte for byte
 */
export function getDownloadExtension(platform: string, extension: string) {
  return platform === 'psx' && extension === 'srm' ? 'mcr' : extension
}

/**
 * A save kept for emulator `core` as other emulators read it, and the kind of file to name it: a DeSmuME .dsv as a
 * plain .sav, and VBA Next's larger file as the cartridge's memory. None when the save is kept as they read it
 */
export function convertDownloadedSave(content: Uint8Array, { core, platform }: { core: string; platform: string }) {
  if (platform === 'nds' && desmumeCores.has(core)) {
    const save = saveFromDsv(content)
    return save ? { content: save, extension: 'sav' } : undefined
  }
  if (platform === 'gba' && core === 'vba_next') {
    const save = gbaSaveFromVbaNext(content)
    return save ? { content: save, extension: 'sav' } : undefined
  }
}

/** Whether a save kept for emulator `core` may be changed as it's downloaded (see convertDownloadedSave) */
export function convertsDownloadedSave({ core, platform }: { core: string; platform: string }) {
  return (platform === 'nds' && desmumeCores.has(core)) || (platform === 'gba' && core === 'vba_next')
}

/** What a save can be downloaded as: the emulator or kind of save memory it's for, and the kind of file */
export interface SaveDownload {
  content: Uint8Array
  extension: string
  /** An emulator, `most` for most emulators, or a kind of a Nintendo 64 cartridge's or controller's memory */
  for: 'controllerPak' | 'desmume' | 'eeprom' | 'flash' | 'most' | 'retroarch' | 'sram'
}

const n64PartNames = { eep: 'eeprom', fla: 'flash', mpk: 'controllerPak', sra: 'sram' } as const

/**
 * The kinds of file a save kept for emulator `core` can be downloaded as, when there is a choice: an N64 save whole or
 * each part the game has written as its own file, and a DS save plain or as DeSmuME's .dsv. The first is what a plain
 * download gives. None when the save downloads in one way only
 */
export function getSaveDownloads(content: Uint8Array, { core, platform }: { core: string; platform: string }) {
  if (platform === 'n64') {
    const parts = n64SaveParts(content)
    if (parts.length === 0) {
      return []
    }
    const whole: SaveDownload = { content, extension: 'srm', for: 'retroarch' }
    return [
      whole,
      ...parts.map(({ content: part, extension }): SaveDownload => ({
        content: part,
        extension,
        for: n64PartNames[extension],
      })),
    ]
  }
  if (platform === 'nds') {
    const kept = desmumeCores.has(core) ? content : undefined
    const plain = kept ? saveFromDsv(kept) : plainDsSave(content as Uint8Array<ArrayBuffer>)
    if (!plain) {
      return []
    }
    const downloads: SaveDownload[] = [
      { content: plain, extension: 'sav', for: 'most' },
      { content: kept ?? dsvOf(plain), extension: 'dsv', for: 'desmume' },
    ]
    return downloads
  }
  return []
}
