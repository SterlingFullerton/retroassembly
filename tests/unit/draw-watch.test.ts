import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { noop } from 'es-toolkit'

// A 3D canvas's drawing functions, as the browser's prototype has them
class FakeContext {
  canvas: unknown
  drawn = 0
  constructor(canvas: unknown) {
    this.canvas = canvas
  }
  drawArrays() {
    this.drawn += 1
  }
}
Object.assign(globalThis, { WebGLRenderingContext: FakeContext })
const { announceDraw, watchDraws } = await import('#@/emulator/draw-watch.ts')
const original = FakeContext.prototype.drawArrays

await describe('watching what a canvas draws', async () => {
  await it('tells each watcher of its own canvas’s draws only', () => {
    const [first, second] = [{}, {}] as unknown as HTMLCanvasElement[]
    const seen: string[] = []
    const stopFirst = watchDraws(first, () => seen.push('first'))
    const stopSecond = watchDraws(second, () => seen.push('second'))
    const context = new FakeContext(first)
    context.drawArrays()
    new FakeContext(second).drawArrays()
    assert.deepEqual(seen, ['first', 'second'])
    assert.equal(context.drawn, 1)
    stopFirst()
    stopSecond()
  })

  await it('puts the drawing functions back however the watchers stop', () => {
    const canvas = {} as unknown as HTMLCanvasElement
    const stops = [watchDraws(canvas, noop), watchDraws(canvas, noop), watchDraws(canvas, noop)]
    assert.notEqual(FakeContext.prototype.drawArrays, original)
    // The first to start stops first, then the last, then the middle one
    stops[0]()
    stops[2]()
    assert.notEqual(FakeContext.prototype.drawArrays, original)
    stops[1]()
    assert.equal(FakeContext.prototype.drawArrays, original)
  })

  await it('tells a canvas’s watchers of a frame its emulator says it drew, as a draw that fills the canvas', () => {
    const [canvas, other] = [
      { height: 384, width: 256 },
      { height: 1, width: 1 },
    ] as unknown as HTMLCanvasElement[]
    const seen: unknown[] = []
    const stop = watchDraws(canvas, (context) => {
      seen.push([context.getParameter(context.FRAMEBUFFER_BINDING), [...context.getParameter(context.VIEWPORT)]])
    })
    const stopOther = watchDraws(other, () => seen.push('other'))
    announceDraw(canvas)
    assert.deepEqual(seen, [[null, [0, 0, 256, 384]]])
    stop()
    stopOther()
    // No one watching: nothing to tell
    announceDraw(canvas)
    assert.equal(seen.length, 1)
  })
})
