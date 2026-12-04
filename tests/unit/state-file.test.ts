import assert from 'node:assert/strict'
import { it } from 'node:test'
import { isWholePicture, isWholeState } from '#@/emulator/state-file.ts'

function bytes(...parts: (number[] | string | Uint8Array)[]) {
  const arrays = parts.map((part) => {
    if (typeof part === 'string') {
      return new TextEncoder().encode(part)
    }
    return part instanceof Uint8Array ? part : Uint8Array.from(part)
  })
  const result = new Uint8Array(arrays.reduce((sum, array) => sum + array.length, 0))
  let offset = 0
  for (const array of arrays) {
    result.set(array, offset)
    offset += array.length
  }
  return result
}

function u32(value: number) {
  const array = new Uint8Array(4)
  new DataView(array.buffer).setUint32(0, value, true)
  return array
}

function u64(value: number) {
  const array = new Uint8Array(8)
  new DataView(array.buffer).setBigUint64(0, BigInt(value), true)
  return array
}

// Three chunks of 4 bytes unpacked, 10 in all, packed to 3, 2 and 1 bytes
const rzip = bytes('#RZIPv', [1], '#', u32(4), u64(10), u32(3), [1, 2, 3], u32(2), [4, 5], u32(1), [6])

await it('takes a compressed snapshot with every chunk as whole', () => {
  assert.equal(isWholeState(rzip), true)
})

await it('takes a compressed snapshot cut short, mid-chunk or after a chunk, as part-written', () => {
  assert.equal(isWholeState(rzip.subarray(0, -1)), false)
  assert.equal(isWholeState(rzip.subarray(0, -5)), false)
  assert.equal(isWholeState(rzip.subarray(0, 12)), false)
})

await it('takes an uncompressed snapshot as whole once it reaches its end block', () => {
  const block = bytes('MEM ', u32(5), [1, 2, 3, 4, 5], [0, 0, 0])
  const whole = bytes('RASTATE', [1], block, 'END ', u32(0))
  assert.equal(isWholeState(whole), true)
  assert.equal(isWholeState(whole.subarray(0, -8)), false)
})

await it('says nothing of a snapshot in another format', () => {
  assert.equal(isWholeState(bytes('M64+SAVE', [0, 1, 2])), undefined)
})

await it('takes a picture as whole once it ends with its IEND chunk', () => {
  const png = bytes([0x89], 'PNG', [13, 10, 26, 10], u32(0), 'IEND', [0xae, 0x42, 0x60, 0x82])
  assert.equal(isWholePicture(png), true)
  assert.equal(isWholePicture(png.subarray(0, -4)), false)
})
