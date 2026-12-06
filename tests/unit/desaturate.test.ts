import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { desaturate } from '../../src/utils/isomorphic/misc.ts'

await describe("the colour of a phone's own strips", async () => {
  await it("is the app's colour at full saturation", () => {
    assert.equal(desaturate('#be123c', 100), '#be123c')
  })

  await it('loses its colour with the saturation, keeping its lightness', () => {
    assert.equal(desaturate('#be123c', 0), '#686868')
    // As hsl(from #be123c h calc(s * 0.3) l) comes out
    assert.equal(desaturate('#be123c', 30), '#824e5b')
  })

  await it("leaves alone what it can't read", () => {
    assert.equal(desaturate('red', 30), 'red')
  })
})
