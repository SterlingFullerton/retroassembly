import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getThumbnailCrop } from '../../src/emulator/saves.ts'

const fourByThree = { height: 3, width: 4 }

await describe('a snapshot picture taken from the canvas', async () => {
  await it("takes the game's picture alone where it's known", () => {
    // A phone held upright: the picture across the top of a tall canvas
    const area = { aspect: 4 / 3, height: 0.346, left: 0, top: 0.065, width: 1 }
    assert.deepEqual(getThumbnailCrop({ height: 2532, width: 1170 }, fourByThree, area), {
      sh: 876,
      sw: 1170,
      sx: 0,
      sy: 165,
    })
  })

  await it('takes the middle of a wide canvas when the picture is unknown', () => {
    assert.deepEqual(getThumbnailCrop({ height: 1080, width: 1920 }, fourByThree), {
      sh: 1080,
      sw: 1440,
      sx: 240,
      sy: 0,
    })
  })

  await it('takes near the top of a tall canvas, where the picture is put, not its middle', () => {
    const crop = getThumbnailCrop({ height: 2532, width: 1170 }, fourByThree)
    assert.equal(crop.sh, 878)
    assert.equal(crop.sy, 165)
  })

  await it("doesn't take an upright area for the picture", () => {
    const whole = { aspect: 1170 / 2532, height: 1, left: 0, top: 0, width: 1 }
    assert.equal(getThumbnailCrop({ height: 2532, width: 1170 }, fourByThree, whole).sy, 165)
  })
})
