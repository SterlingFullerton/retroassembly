import assert from 'node:assert/strict'
import { it } from 'node:test'
import { unturnPoint } from '#@/emulator/rotate-game.ts'

const center = { x: 100, y: 50 }

await it('turns a point on a picture turned right back to where it is upright', () => {
  // Turned a quarter right, the picture's top edge is on the right: a point right of centre was above it
  assert.deepEqual(unturnPoint({ x: 130, y: 50 }, center, 90), { x: 100, y: 20 })
  assert.deepEqual(unturnPoint({ x: 100, y: 80 }, center, 90), { x: 130, y: 50 })
})

await it('turns a point on a picture turned left back the other way', () => {
  assert.deepEqual(unturnPoint({ x: 130, y: 50 }, center, -90), { x: 100, y: 80 })
  assert.deepEqual(unturnPoint({ x: 100, y: 20 }, center, -90), { x: 130, y: 50 })
})

await it('leaves the centre, and an upright picture, as they are', () => {
  assert.deepEqual(unturnPoint(center, center, 90), center)
  assert.deepEqual(unturnPoint({ x: 7, y: 9 }, center, 0), { x: 7, y: 9 })
})
