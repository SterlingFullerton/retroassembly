import assert from 'node:assert/strict'
import { it } from 'node:test'
import { fitWithin, shrinkThumbnail } from '#@/emulator/thumbnail.ts'

await it('fits a large picture within the side on its longer edge, keeping its shape', () => {
  assert.deepEqual(fitWithin({ height: 2160, width: 3840 }), { height: 360, width: 640 })
  assert.deepEqual(fitWithin({ height: 1440, width: 1080 }), { height: 640, width: 480 })
})

await it('leaves a picture small enough as it is', () => {
  assert.deepEqual(fitWithin({ height: 240, width: 320 }), { height: 240, width: 320 })
})

await it('sends the picture as it was where it can’t be read', async () => {
  const picture = new Blob(['not a picture'], { type: 'image/png' })
  assert.equal(await shrinkThumbnail(picture), picture)
})
