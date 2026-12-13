// A DS game's own save, as melonDS keeps it: the plain save, a .sav. DeSmuME keeps the same save in a .dsv, padded and
// followed by a footer that says how long it is. A linked game is played with melonDS DS, which reads and writes the
// plain save, and keeps it as melonDS's: the player's next game with melonDS continues from it, and one with DeSmuME
// does too when it's made into a .dsv like theirs (as the server's linked games do, server/internal/library)

/** The emulator a linked game's save is kept as, and its file type */
export const linkedSaveCore = 'melonds'
export const linkedSaveType = 'sav'

/** The emulators that keep a DS game's save as a .dsv */
export const desmumeCores: ReadonlySet<string> = new Set(['desmume', 'desmume2015'])

const encoder = new TextEncoder()
const saveMark = encoder.encode('|-DESMUME SAVE-|')
const footerText = encoder.encode('|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:')
// The footer's numbers, before its mark: the save's length, its padded length, its kind, its address size, its memory
// size and the footer's version
const footerNumbers = 6 * 4

function matches(bytes: Uint8Array, at: number, expected: Uint8Array) {
  return at >= 0 && expected.every((byte, index) => bytes[at + index] === byte)
}

/** How long the save in a .dsv is, or none when it isn't one */
function dsvSaveLength(dsv: Uint8Array) {
  const end = dsv.length - saveMark.length
  const numbers = end - footerNumbers
  const text = numbers - footerText.length
  if (text < 0 || !matches(dsv, end, saveMark) || !matches(dsv, text, footerText)) {
    return
  }
  const length = new DataView(dsv.buffer, dsv.byteOffset, dsv.byteLength).getUint32(numbers, true)
  return length > 0 && length <= text ? length : undefined
}

/** The plain save in a DeSmuME .dsv, or none when it isn't one */
export function saveFromDsv(dsv: Uint8Array) {
  const length = dsvSaveLength(dsv)
  return length === undefined ? undefined : dsv.slice(0, length)
}

// DeSmuME's kinds of save memory by length, with how many bytes an address takes: a kind's number in the footer is its
// place here, from 1 (save_types in DeSmuME's mc.cpp). A length not here is kind 0, which DeSmuME works out as it runs
const desmumeKinds = [
  [512, 1],
  [8 * 1024, 2],
  [64 * 1024, 2],
  [32 * 1024, 2],
  ...Array.from({ length: 9 }, (_, index) => [256 * 1024 * 2 ** index, 3]),
]

/** A plain save made into a .dsv, with the footer DeSmuME writes when it takes in a plain .sav */
export function dsvOf(save: Uint8Array) {
  const kind = desmumeKinds.findIndex(([size]) => size === save.length) + 1
  const addressSize = kind ? desmumeKinds[kind - 1][1] : 0
  const numbers = save.length + footerText.length
  const dsv = new Uint8Array(numbers + footerNumbers + saveMark.length)
  dsv.set(save)
  dsv.set(footerText, save.length)
  const view = new DataView(dsv.buffer)
  // Its length, the length it's padded to, its kind, its address size, its memory size and the footer's version (0)
  for (const [index, number] of [save.length, save.length, kind, addressSize, save.length].entries()) {
    view.setUint32(numbers + index * 4, number, true)
  }
  dsv.set(saveMark, numbers + footerNumbers)
  return dsv
}

/** A plain save made into a .dsv like `like`, a DeSmuME save of the same game: only one of the same length can be */
export function dsvFromSave(save: Uint8Array, like: Uint8Array) {
  const length = dsvSaveLength(like)
  if (length !== save.length) {
    return
  }
  const dsv = new Uint8Array(like)
  dsv.set(save)
  return dsv
}
