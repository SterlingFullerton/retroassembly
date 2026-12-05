import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dsvFromSave, saveFromDsv } from '#@/emulator/linked-ds/ds-save.ts'
import { createLinkHub, everyone } from '#@/emulator/linked-ds/hub.ts'
import { canHostLinked, getConsoleOrigins, getLinkedCount } from '#@/emulator/linked-ds/origins.ts'
import { createSaveReceiver, maxSaveSize, type SaveMessage, toPieces } from '#@/emulator/linked-ds/save-link.ts'
import { pickConsole } from '#@/emulator/linked-ds/seats.ts'

function recordingHub() {
  const delivered: [to: number, bytes: number[], from: number][] = []
  const joined: number[] = []
  const left: number[] = []
  const hub = createLinkHub({ onJoin: (id) => joined.push(id), onLeave: (id) => left.push(id) })
  for (const id of [0, 1, 2, 3]) {
    hub.join(id, (bytes, from) => delivered.push([id, [...bytes], from]))
  }
  return { delivered, hub, joined, left }
}

await describe('linked DS hub', async () => {
  await it('tells the host of each other console joining, once', () => {
    const { hub, joined } = recordingHub()
    hub.join(2, (bytes) => bytes)
    assert.deepEqual(joined, [1, 2, 3])
  })

  await it('passes a packet to the console it is for', () => {
    const { delivered, hub } = recordingHub()
    hub.route(2, new Uint8Array([1, 2]), 0)
    assert.deepEqual(delivered, [[0, [1, 2], 2]])
  })

  await it('passes a packet for everyone to every other console, each its own copy', () => {
    const { hub } = createLinkHubWithBuffers()
    const bytes = new Uint8Array([7])
    hub.route(0, bytes, everyone)
    const received = hub.received()
    assert.deepEqual(
      received.map(([to, , from]) => [to, from]),
      [
        [1, 0],
        [2, 0],
        [3, 0],
      ],
    )
    assert.equal(new Set(received.map(([, buffer]) => buffer)).size, 3)
    assert.equal(received.at(-1)?.[1], bytes)
  })

  await it("never sends a console its own packet, nor one for a console that isn't there", () => {
    const { delivered, hub } = recordingHub()
    hub.route(1, new Uint8Array([1]), 1)
    hub.route(1, new Uint8Array([1]), 9)
    assert.deepEqual(delivered, [])
  })

  await it('stops passing packets to a console that left, and tells the host', () => {
    const { delivered, hub, left } = recordingHub()
    hub.leave(3)
    hub.leave(3)
    hub.route(0, new Uint8Array([5]), everyone)
    assert.deepEqual(left, [3])
    assert.deepEqual(
      delivered.map(([to]) => to),
      [1, 2],
    )
    assert.deepEqual(hub.ids(), [0, 1, 2])
  })
})

function createLinkHubWithBuffers() {
  const received: [to: number, bytes: Uint8Array, from: number][] = []
  const hub = createLinkHub()
  for (const id of [0, 1, 2, 3]) {
    hub.join(id, (bytes, from) => received.push([id, bytes, from]))
  }
  return { hub: { ...hub, received: () => received } }
}

await describe('linked DS consoles’ origins', async () => {
  const location = { port: '8010', protocol: 'http:' }

  await it('uses the origins the server lists', () => {
    assert.deepEqual(getConsoleOrigins({ configured: ['https://ds1.games.example'], dev: true, location }), [
      'https://ds1.games.example',
    ])
  })

  await it('gives each console a name under localhost on the dev server, and none elsewhere', () => {
    assert.deepEqual(getConsoleOrigins({ configured: [], dev: true, location }), [
      'http://c1.localhost:8010',
      'http://c2.localhost:8010',
      'http://c3.localhost:8010',
    ])
    assert.deepEqual(getConsoleOrigins({ configured: [], dev: false, location }), [])
  })

  await it('reads how many consoles were asked for, as many as there are origins for', () => {
    assert.equal(getLinkedCount('4', 3), 4)
    assert.equal(getLinkedCount('4', 1), 2)
    assert.equal(getLinkedCount('9', 3), 4)
    assert.equal(getLinkedCount('1', 3), undefined)
    assert.equal(getLinkedCount('two', 3), undefined)
    assert.equal(getLinkedCount(null, 3), undefined)
    assert.equal(getLinkedCount('2', 0), undefined)
  })
})

await describe('who can host linked consoles', async () => {
  await it('takes a computer with a fine pointer and a processor per console', () => {
    assert.equal(canHostLinked({ finePointer: true, mobile: false, processors: 8 }), true)
    assert.equal(canHostLinked({ finePointer: true, mobile: false, processors: 4 }), true)
  })

  await it('leaves out phones, touch-only devices and too few processors', () => {
    assert.equal(canHostLinked({ finePointer: true, mobile: true, processors: 8 }), false)
    assert.equal(canHostLinked({ finePointer: false, mobile: false, processors: 8 }), false)
    assert.equal(canHostLinked({ finePointer: true, mobile: false, processors: 2 }), false)
  })
})

await describe('console for the next friend', async () => {
  await it('gives the first free console after the host', () => {
    assert.equal(pickConsole({ closed: new Set(), count: 4, inUse: new Set() }), 1)
    assert.equal(pickConsole({ closed: new Set(), count: 4, inUse: new Set([1, 3]) }), 2)
  })

  await it('reuses a console a friend left', () => {
    assert.equal(pickConsole({ closed: new Set(), count: 3, inUse: new Set([2]) }), 1)
  })

  await it('skips closed consoles and gives none when all are taken', () => {
    assert.equal(pickConsole({ closed: new Set([1]), count: 3, inUse: new Set() }), 2)
    assert.equal(pickConsole({ closed: new Set([2]), count: 3, inUse: new Set([1]) }), undefined)
    assert.equal(pickConsole({ closed: new Set(), count: 2, inUse: new Set([1]) }), undefined)
    assert.equal(pickConsole({ closed: new Set(), count: 1, inUse: new Set() }), undefined)
  })
})

// A DeSmuME .dsv of `save`: padded, then the footer, its numbers and its mark
function makeDsv(save: number[], padded: number) {
  const encoder = new TextEncoder()
  const text = encoder.encode('|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:')
  const numbers = new Uint8Array(24)
  new DataView(numbers.buffer).setUint32(0, save.length, true)
  new DataView(numbers.buffer).setUint32(4, padded, true)
  const mark = encoder.encode('|-DESMUME SAVE-|')
  const body = new Uint8Array(padded).fill(0xff)
  body.set(save)
  return new Uint8Array([...body, ...text, ...numbers, ...mark])
}

await describe('DS saves', async () => {
  await it('takes the plain save out of a .dsv, and makes one into a .dsv like another', () => {
    const dsv = makeDsv([1, 2, 3, 4], 8)
    assert.deepEqual([...(saveFromDsv(dsv) ?? [])], [1, 2, 3, 4])
    const made = dsvFromSave(new Uint8Array([9, 8, 7, 6]), dsv)
    assert.deepEqual([...(saveFromDsv(made ?? new Uint8Array()) ?? [])], [9, 8, 7, 6])
    assert.equal(made?.length, dsv.length)
  })

  await it('takes a plain save for none, and makes no .dsv of a save of another length', () => {
    assert.equal(saveFromDsv(new Uint8Array([1, 2, 3, 4])), undefined)
    assert.equal(dsvFromSave(new Uint8Array([1, 2]), makeDsv([1, 2, 3, 4], 8)), undefined)
  })
})

function passOn(message: SaveMessage) {
  const heard: SaveMessage[] = []
  const take = createSaveReceiver((each) => heard.push(each))
  for (const piece of toPieces(message)) {
    take(typeof piece === 'string' ? piece : piece.buffer)
  }
  return heard
}

await describe('linked console saves', async () => {
  await it('passes a save on in pieces, whole', () => {
    const content = new Uint8Array(300_000).map((_, index) => index % 251)
    assert.ok(toPieces({ content, kind: 'save' }).length > 2)
    const [heard] = passOn({ content, kind: 'save' })
    assert.equal(heard?.kind, 'save')
    assert.deepEqual(heard?.kind === 'save' ? heard.content : undefined, content)
  })

  await it('passes on the save a console starts from, a blank one, and whether it is kept', () => {
    assert.deepEqual(passOn({ content: new Uint8Array([1, 2]), keep: true, kind: 'start' }), [
      { content: new Uint8Array([1, 2]), keep: true, kind: 'start' },
    ])
    assert.deepEqual(passOn({ keep: false, kind: 'start' }), [{ content: undefined, keep: false, kind: 'start' }])
    assert.deepEqual(passOn({ kind: 'want' }), [{ kind: 'want' }])
  })

  await it('drops what is too large, or more than was said, or not a header', () => {
    assert.deepEqual(toPieces({ content: new Uint8Array(maxSaveSize + 1), kind: 'save' }), [])
    const heard: SaveMessage[] = []
    const take = createSaveReceiver((each) => heard.push(each))
    take(JSON.stringify({ kind: 'save', size: maxSaveSize + 1 }))
    take(new Uint8Array(4).buffer)
    take(JSON.stringify({ kind: 'save', size: 2 }))
    take(new Uint8Array(3).buffer)
    take('not json')
    take(new Uint8Array(2).buffer)
    take(JSON.stringify({ kind: 'other', size: 0 }))
    assert.deepEqual(heard, [])
  })
})
