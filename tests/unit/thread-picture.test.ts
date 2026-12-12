// A threaded emulator's picture, handed over by its thread (thread-picture.ts): the lines put before the thread's
// script, run here in a stand-in for a thread, and the page's side of the ports

// oxlint-disable max-classes-per-file -- stand-ins for the browser's classes
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

// What a thread has of a 3D canvas: the drawing functions the script watches
class FakeCanvas {
  height = 384
  width = 256
}
class FakeContext {
  canvas: unknown
  bound: unknown[] = []
  drawn = 0
  READ_FRAMEBUFFER = 1
  constructor(canvas: unknown) {
    this.canvas = canvas
  }
  bindFramebuffer(target: number, framebuffer: unknown) {
    this.bound = [target, framebuffer]
  }
  drawArrays() {
    this.drawn += 1
  }
  drawElements() {
    this.drawn += 1
  }
  drawArraysInstanced() {
    this.drawn += 1
  }
}

interface Scope {
  hear?: (event: { data: unknown }) => void
  taken: unknown[]
}

/** The script, run as on a thread: what it listens with, and the canvases it took a frame of */
function startThread(threadPictureScript: string) {
  class Context extends FakeContext {}
  const scope: Scope = { taken: [] }
  const self = { WebGL2RenderingContext: Context }
  // oxlint-disable-next-line typescript/no-implied-eval, no-new-func -- the script is the thread's, a string as it's started from
  new Function(
    'self',
    'WorkerGlobalScope',
    'OffscreenCanvas',
    'addEventListener',
    'createImageBitmap',
    threadPictureScript,
  )(
    self,
    {},
    FakeCanvas,
    (_type: string, hear: Scope['hear']) => {
      scope.hear = hear
    },
    (canvas: unknown) => {
      scope.taken.push(canvas)
      return Promise.resolve({ frameOf: canvas })
    },
  )
  return { Context, scope }
}

/** A port as the thread has it: what it sent, and the page's word given to it */
function createPort() {
  const sent: unknown[] = []
  const port = {
    onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
    postMessage: (frame: unknown) => sent.push(frame),
  }
  return { port, say: (data: unknown) => port.onmessage?.({ data }), sent }
}

async function turn() {
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

const { threadPictureScript } = await import('#@/emulator/thread-picture.ts')

await describe('the lines that have a thread hand over its picture', async () => {
  await it('do nothing until the page wants the picture, and nothing once it no longer does', async () => {
    const { Context, scope } = startThread(threadPictureScript)
    const { port, say, sent } = createPort()
    const context = new Context(new FakeCanvas())
    context.drawArrays()
    scope.hear?.({ data: { threadPicturePort: port } })
    context.drawArrays()
    await turn()
    assert.deepEqual(sent, [])
    say(true)
    context.drawArrays()
    await turn()
    assert.equal(sent.length, 1)
    say(false)
    context.drawElements()
    await turn()
    assert.equal(sent.length, 1)
    // The emulator's drawing went on all the while
    assert.equal(context.drawn, 4)
  })

  await it('send one frame for a turn of the emulator, however much it drew', async () => {
    const { Context, scope } = startThread(threadPictureScript)
    const { port, say, sent } = createPort()
    scope.hear?.({ data: { threadPicturePort: port } })
    say(true)
    const canvas = new FakeCanvas()
    const context = new Context(canvas)
    context.drawArrays()
    context.drawElements()
    context.drawArrays()
    await turn()
    assert.deepEqual(sent, [{ frameOf: canvas }])
    context.drawArraysInstanced()
    await turn()
    assert.equal(sent.length, 2)
  })

  await it('send no more than three frames the page hasn’t said it took', async () => {
    const { Context, scope } = startThread(threadPictureScript)
    const { port, say, sent } = createPort()
    scope.hear?.({ data: { threadPicturePort: port } })
    say(true)
    const context = new Context(new FakeCanvas())
    for (let frame = 0; frame < 5; frame += 1) {
      context.drawArrays()
      await turn()
    }
    assert.equal(sent.length, 3)
    say('took')
    // Still wanted: what the page says back isn't a change of mind
    context.drawArrays()
    await turn()
    assert.equal(sent.length, 4)
    context.drawArrays()
    await turn()
    assert.equal(sent.length, 4)
    // Asked again, as the page does for a new friend, the frames still owed are given up on
    say(false)
    say(true)
    context.drawArrays()
    await turn()
    assert.equal(sent.length, 5)
  })

  await it('leave out drawing that isn’t to the canvas itself, or is to a canvas that isn’t a thread’s', async () => {
    const { Context, scope } = startThread(threadPictureScript)
    const { port, say, sent } = createPort()
    scope.hear?.({ data: { threadPicturePort: port } })
    say(true)
    const context = new Context(new FakeCanvas())
    // A step on the way to the picture, drawn to a framebuffer
    context.bindFramebuffer(0, {})
    context.drawArrays()
    await turn()
    assert.deepEqual(sent, [])
    // What's read from doesn't change what's drawn to
    context.bindFramebuffer(context.READ_FRAMEBUFFER, null)
    context.drawArrays()
    await turn()
    assert.deepEqual(sent, [])
    context.bindFramebuffer(0, null)
    context.drawArrays()
    await turn()
    assert.equal(sent.length, 1)
    new Context({}).drawArrays()
    await turn()
    assert.equal(sent.length, 1)
  })

  await it('ignore messages that aren’t the port', () => {
    const { scope } = startThread(threadPictureScript)
    scope.hear?.({ data: undefined })
    scope.hear?.({ data: { cmd: 'run' } })
  })
})

await describe('the page’s side of a thread’s picture', async () => {
  // The page's Worker, MessageChannel and ImageBitmap, as far as the ports go
  class FakeBitmap {
    closed = false
    close() {
      this.closed = true
    }
  }
  class FakePort {
    closed = false
    heard: unknown[] = []
    listener?: (event: { data: unknown }) => void
    addEventListener(_type: string, listener: FakePort['listener']) {
      this.listener = listener
    }
    close() {
      this.closed = true
    }
    postMessage(data: unknown) {
      this.heard.push(data)
    }
    start() {
      this.heard.push('started')
    }
  }
  const channels: { port1: FakePort; port2: FakePort }[] = []
  class FakeChannel {
    port1 = new FakePort()
    port2 = new FakePort()
    constructor() {
      channels.push(this)
    }
  }
  class FakeWorker {
    posted: unknown[] = []
    terminated = false
    url: string
    constructor(url: string) {
      this.url = url
    }
    postMessage(data: unknown) {
      this.posted.push(data)
    }
    terminate() {
      this.terminated = true
    }
  }
  Object.assign(globalThis, { ImageBitmap: FakeBitmap, MessageChannel: FakeChannel, Worker: FakeWorker })
  const { giveThreadsPicturePorts, watchThreadPicture } = await import('#@/emulator/thread-picture.ts')
  giveThreadsPicturePorts('blob:threads')

  await it('gives a port to each thread of the emulator, and to no other worker', () => {
    const other = new Worker('blob:relay') as unknown as FakeWorker
    assert.deepEqual(other.posted, [])
    assert.equal(channels.length, 0)
    const thread = new Worker('blob:threads') as unknown as FakeWorker
    assert.deepEqual(thread.posted, [{ threadPicturePort: channels[0].port2 }])
    // Not asked for its picture: no one's watching
    assert.deepEqual(channels[0].port1.heard, ['started'])
    thread.terminate()
  })

  await it('asks for the picture while it’s watched, of the threads running and those started meanwhile', () => {
    channels.length = 0
    const running = new Worker('blob:threads') as unknown as FakeWorker
    const frames: unknown[] = []
    const stop = watchThreadPicture((frame) => frames.push(frame))
    assert.deepEqual(channels[0].port1.heard, ['started', true])
    const later = new Worker('blob:threads') as unknown as FakeWorker
    assert.deepEqual(channels[1].port1.heard, ['started', true])
    const frame = new FakeBitmap()
    channels[1].port1.listener?.({ data: frame })
    assert.deepEqual(frames, [frame])
    // Told it was taken, for the thread to take the next
    assert.deepEqual(channels[1].port1.heard, ['started', true, 'took'])
    stop()
    assert.deepEqual(channels[0].port1.heard, ['started', true, false])
    assert.deepEqual(channels[1].port1.heard, ['started', true, 'took', false])
    // A frame that was on its way: closed, with no one to give it to, and still said to be taken
    const late = new FakeBitmap()
    channels[1].port1.listener?.({ data: late })
    assert.equal(late.closed, true)
    assert.equal(frames.length, 1)
    assert.deepEqual(channels[1].port1.heard, ['started', true, 'took', false, 'took'])
    running.terminate()
    later.terminate()
  })

  await it('forgets a thread that’s ended', () => {
    channels.length = 0
    const thread = new Worker('blob:threads') as unknown as FakeWorker
    thread.terminate()
    assert.equal(thread.terminated, true)
    assert.equal(channels[0].port1.closed, true)
    const stop = watchThreadPicture(() => assert.fail('no thread is running'))
    assert.deepEqual(channels[0].port1.heard, ['started'])
    stop()
  })
})
