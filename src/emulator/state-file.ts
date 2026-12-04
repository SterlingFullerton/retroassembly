// Whether a snapshot RetroArch is writing is all there yet. It writes one over several frames, so a file that stops
// growing for a moment isn't necessarily finished: frames held up (a page in the background, a busy browser) leave it
// part-written, and RetroArch later turns such a snapshot down without a word. Each format says how long it should be

const rzipMagic = '#RZIPv'
const rastateMagic = 'RASTATE'

function readText(bytes: Uint8Array, start: number, length: number) {
  return String.fromCodePoint(...bytes.subarray(start, start + length))
}

/**
 * Whether `bytes` is a whole snapshot: `true` or `false` for RetroArch's own formats, compressed (RZIP) or not, and
 * `undefined` for anything else, which says nothing of its length
 */
export function isWholeState(bytes: Uint8Array): boolean | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (readText(bytes, 0, rzipMagic.length) === rzipMagic) {
    // "#RZIPv", its version, "#", the size of each chunk unpacked and of the whole unpacked; then each chunk, packed,
    // after its packed size
    const headerSize = 20
    if (bytes.length < headerSize) {
      return false
    }
    const chunkSize = view.getUint32(8, true)
    const total = Number(view.getBigUint64(12, true))
    const chunks = chunkSize ? Math.ceil(total / chunkSize) : 0
    let offset = headerSize
    for (let chunk = 0; chunk < chunks; chunk += 1) {
      if (offset + 4 > bytes.length) {
        return false
      }
      offset += 4 + view.getUint32(offset, true)
    }
    return offset === bytes.length
  }
  if (readText(bytes, 0, rastateMagic.length) === rastateMagic) {
    // "RASTATE", its version, then blocks of a name, a size and what's in them, each padded to 8 bytes, to "END "
    let offset = 8
    while (offset + 8 <= bytes.length) {
      const name = readText(bytes, offset, 4)
      const size = view.getUint32(offset + 4, true)
      if (name === 'END ') {
        return true
      }
      offset = Math.ceil((offset + 8 + size) / 8) * 8
    }
    return false
  }
}

/** Whether `bytes` is a whole PNG picture, as a snapshot's thumbnail is: one ends with its IEND chunk and its checksum */
export function isWholePicture(bytes: Uint8Array) {
  return bytes.length >= 12 && readText(bytes, bytes.length - 8, 4) === 'IEND'
}
