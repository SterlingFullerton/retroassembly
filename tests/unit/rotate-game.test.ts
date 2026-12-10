import assert from 'node:assert/strict'
import { it } from 'node:test'
import { shareOfTurned, unturnPoint } from '#@/emulator/rotate-game.ts'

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

function near(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  assert.ok(
    Math.abs(actual.x - expected.x) < 1e-9 && Math.abs(actual.y - expected.y) < 1e-9,
    `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`,
  )
}

await it('measures a point on an upright picture from its top left', () => {
  const box = { height: 384, left: 10, top: 20, width: 256 }
  near(shareOfTurned({ x: 10, y: 20 }, box, 'none'), { x: 0, y: 0 })
  near(shareOfTurned({ x: 138, y: 308 }, box, 'none'), { x: 0.5, y: 0.75 })
})

// A DS picture, 256 by 384 upright, lying on its side: on the screen it's 384 wide and 256 tall
const lying = { height: 256, left: 100, top: 50, width: 384 }

await it('measures a point on a picture turned right against the picture upright', () => {
  // Its top edge is on the right, so its top left corner is the screen's top right
  near(shareOfTurned({ x: 484, y: 50 }, lying, 'right'), { x: 0, y: 0 })
  near(shareOfTurned({ x: 100, y: 306 }, lying, 'right'), { x: 1, y: 1 })
  // The middle of the touch screen, the picture's lower half, is left of the centre
  near(shareOfTurned({ x: 196, y: 178 }, lying, 'right'), { x: 0.5, y: 0.75 })
})

await it('measures a point on a picture turned left the other way round', () => {
  // Its top edge is on the left, so its top left corner is the screen's bottom left
  near(shareOfTurned({ x: 100, y: 306 }, lying, 'left'), { x: 0, y: 0 })
  near(shareOfTurned({ x: 484, y: 50 }, lying, 'left'), { x: 1, y: 1 })
  near(shareOfTurned({ x: 388, y: 178 }, lying, 'left'), { x: 0.5, y: 0.75 })
})
