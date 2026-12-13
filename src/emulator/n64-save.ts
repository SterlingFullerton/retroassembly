// A Nintendo 64 game's own save as Mupen64Plus-Next keeps it: one .srm holding every kind of save memory a cartridge or
// its controllers can have, one after another (libretro/libretro_memory.h in mupen64plus-libretro-nx). Project64 and
// most other emulators keep each kind in a file of its own: an .eep, an .mpk, an .sra or an .fla.
//
// SRAM and FlashRAM are kept with each 4 bytes in the order Project64 keeps them too, so a Project64 file goes in as it
// is. A file dumped from a cartridge has each 4 bytes the other way round, and nothing in it tells them apart.

const eepromSize = 0x8_00
const controllerPakSize = 0x80_00
const controllerPaks = 4
const sramSize = 0x80_00
const flashSize = 0x2_00_00

/** Where each kind of save memory sits in the .srm, and how much room it has */
const parts = {
  controllerPaks: { at: eepromSize, size: controllerPakSize * controllerPaks },
  eeprom: { at: 0, size: eepromSize },
  flash: { at: eepromSize + controllerPakSize * controllerPaks + sramSize, size: flashSize },
  sram: { at: eepromSize + controllerPakSize * controllerPaks, size: sramSize },
}

/** How long Mupen64Plus-Next's .srm is */
export const n64SaveSize = parts.flash.at + parts.flash.size

// What the parts hold before a game writes to them: erased memory reads 0xff, and a Controller Pak is formatted
const erased = 0xff
const pageSize = 256

/** A Controller Pak with nothing on it, as Mupen64Plus formats one (format_mempak in its mempak.c) */
function blankControllerPak() {
  const pak = new Uint8Array(controllerPakSize)
  const view = new DataView(pak.buffer)

  // Page 0: its ID block, 32 bytes, at the second of eight places and again at the fourth, fifth and seventh. The ID
  // is a serial number (six words), the device (1), its banks (1) and version (0), then a sum of the words before
  const id = 32
  const serial = crypto.getRandomValues(new Uint32Array(6))
  for (const [index, word] of serial.entries()) {
    view.setUint32(id + index * 4, word)
  }
  view.setUint16(id + 24, 1)
  pak[id + 26] = 1
  let sum = 0
  for (let at = 0; at < 28; at += 2) {
    sum += view.getUint16(id + at)
  }
  // DataView and Uint8Array keep only the low bits, as the pak's 16 and 8 bit sums do
  view.setUint16(id + 28, sum)
  view.setUint16(id + 30, 0xff_f2 - sum)
  for (const copy of [3, 4, 6]) {
    pak.copyWithin(copy * 32, id, id + 32)
  }

  // Page 1: the index of its pages. The first five are its own, and the rest are marked free (3). The second byte is
  // the sum of the free pages' entries. Page 2 is a copy of page 1
  const index = pageSize
  const firstFree = 5
  for (let page = firstFree; page < 128; page += 1) {
    view.setUint16(index + page * 2, 3)
  }
  let indexSum = 0
  for (let at = index + firstFree * 2; at < index + pageSize; at += 1) {
    indexSum += pak[at]
  }
  pak[index + 1] = indexSum
  pak.copyWithin(pageSize * 2, index, index + pageSize)
  return pak
}

/** An .srm with nothing saved in it, as the emulator starts a game with none */
function blankN64Save() {
  const save = new Uint8Array(n64SaveSize).fill(erased)
  for (let pak = 0; pak < controllerPaks; pak += 1) {
    save.set(blankControllerPak(), parts.controllerPaks.at + pak * controllerPakSize)
  }
  return save
}

/** The part of the .srm a file of kind `extension` and `size` bytes is, or none when it can't be one */
function partOf(extension: string, size: number) {
  const eeprom = size === 512 || size === eepromSize
  switch (extension) {
    case 'eep':
      return eeprom ? parts.eeprom : undefined

    case 'fla':
      return size === flashSize ? parts.flash : undefined

    // One Controller Pak, which is the first player's, or all four
    case 'mpk':
      return size === controllerPakSize || size === parts.controllerPaks.size ? parts.controllerPaks : undefined

    case 'sra':
      return size === sramSize ? parts.sram : undefined

    // A file of another kind is taken only when its length says what it is: SRAM and one Controller Pak are the same
    // length, as FlashRAM and four are
    default:
      return eeprom ? parts.eeprom : undefined
  }
}

/**
 * A save file picked for a Nintendo 64 game, named `fileName`, made into Mupen64Plus-Next's .srm: the same bytes when
 * it is one, or the game's current save `current` with the file put in its part. Its other parts are left as they
 * are, so a game with an .eep and an .mpk is given both one after the other. None when the file can't be a save
 */
export function convertN64Save(content: Uint8Array<ArrayBuffer>, fileName: string, current?: Uint8Array) {
  if (content.length === n64SaveSize) {
    return content
  }
  const extension = fileName.includes('.') ? (fileName.split('.').pop()?.toLowerCase() ?? '') : ''
  const part = partOf(extension, content.length)
  if (!part) {
    return
  }
  const save = current?.length === n64SaveSize ? new Uint8Array(current) : blankN64Save()
  // A smaller file than its part leaves the rest erased, as a 4 kbit EEPROM in the 16 kbit room
  if (part !== parts.controllerPaks) {
    save.fill(erased, part.at, part.at + part.size)
  }
  save.set(content, part.at)
  return save
}

function isErased(memory: Uint8Array) {
  return memory.every((byte) => byte === erased)
}

/** Whether a Controller Pak holds anything: its index marks a page in use (anything but free, 3) */
function controllerPakUsed(pak: Uint8Array) {
  if (isErased(pak)) {
    return false
  }
  const view = new DataView(pak.buffer, pak.byteOffset, pak.byteLength)
  for (let page = 5; page < 128; page += 1) {
    if (view.getUint16(pageSize + page * 2) !== 3) {
      return true
    }
  }
  return false
}

/** The parts of an N64 save a game has written to, as the files Project64 and most other emulators keep them in */
export function n64SaveParts(save: Uint8Array) {
  if (save.length !== n64SaveSize) {
    return []
  }
  function part({ at, size }: { at: number; size: number }) {
    return save.subarray(at, at + size)
  }
  const files: { content: Uint8Array; extension: 'eep' | 'fla' | 'mpk' | 'sra' }[] = []
  const eeprom = part(parts.eeprom)
  if (!isErased(eeprom)) {
    // A 4 kbit EEPROM leaves the rest of its room erased
    files.push({
      content: isErased(eeprom.subarray(512)) ? eeprom.slice(0, 512) : new Uint8Array(eeprom),
      extension: 'eep',
    })
  }
  // The first player's Controller Pak, which is the one a game's save is on
  const pak = save.subarray(parts.controllerPaks.at, parts.controllerPaks.at + controllerPakSize)
  if (controllerPakUsed(pak)) {
    files.push({ content: new Uint8Array(pak), extension: 'mpk' })
  }
  for (const [extension, memory] of [
    ['sra', part(parts.sram)],
    ['fla', part(parts.flash)],
  ] as const) {
    if (!isErased(memory)) {
      files.push({ content: new Uint8Array(memory), extension })
    }
  }
  return files
}
