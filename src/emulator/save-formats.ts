// A game's own save as other emulators and devices keep it, made into the file this app's emulator reads. A DS save is
// the cartridge's memory (melonDS's .sav), which DeSmuME follows with a footer (.dsv) and an Action Replay DS precedes
// with a header (.duc). A PlayStation save is a 128 KB memory card, which PCSX ReARMed keeps bare as its .srm, as the
// .mcr and .mcd of other emulators are; a DexDrive (.gme), Connectix VGS (.vgs) and a PSP (.VMP) put a header before it

import { desmumeCores, saveFromDsv } from './linked-ds/ds-save.ts'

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
  // DeSmuME is given its own .dsv as it is
  if (desmumeCores.has(core) && endsWith(content, desmumeMark)) {
    return saveFromDsv(content) ? content : undefined
  }
  return plainDsSave(content)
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
  { core, platform }: { core: string; platform: string },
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
  // Another console's save is its cartridge's memory, with nothing to tell it by: only files that are plainly
  // something else are turned away
  const foreign = [zipMark, nocashMark].some((mark) => startsWith(content, mark)) || endsWith(content, desmumeMark)
  return foreign ? undefined : content
}

const commonExtensions = ['.srm', '.sav']
const extensionsByPlatform: Partial<Record<string, string[]>> = {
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
