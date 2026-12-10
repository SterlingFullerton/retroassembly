// Stress tests for the linked DS (DS multiplayer) code: the packet hub under random console join, leave and route
// bursts, the save channel's piece reassembly against garbage and overruns, and the emulator's netpacket bridge

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createLinkHub, everyone, hostId } from '#@/emulator/linked-ds/hub.ts'
import { getNetpacket } from '#@/emulator/linked-ds/protocol.ts'
import { createSaveReceiver, maxSaveSize, toPieces } from '#@/emulator/linked-ds/save-link.ts'

/** A small deterministic PRNG, so a failing run can be replayed from its seed (a whole number under 2³¹) */
function lcg(seed: number) {
  let state = seed % 2 ** 31
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31
    return state / 2 ** 31
  }
}

/** Delivers to a console that isn't listened to here */
function unheard() {
  // Nothing to hear: these tests only count joins and leaves
}

function bytes(size: number, fill: number) {
  const out = new Uint8Array(size)
  out.fill(fill % 256)
  return out
}

function sameContent(a: Uint8Array | undefined, b: Uint8Array | undefined) {
  if (a === undefined || b === undefined) {
    return a === b || (a === undefined && b === undefined)
  }
  return a.length === b.length && a.every((byte, at) => byte === b[at])
}

await describe('linked DS hub under stress', async () => {
  for (const seed of [1, 42, 1234, 987_654_321]) {
    await it(`keeps its promises over 2000 random joins, leaves and routes (seed ${seed})`, () => {
      const rnd = lcg(seed)
      const joined = new Set<number>()
      const joins: number[] = []
      const leaves: number[] = []
      const hub = createLinkHub({ onJoin: (id) => joins.push(id), onLeave: (id) => leaves.push(id) })
      // What each console has been delivered, by id
      const received = new Map<number, { bytes: Uint8Array; from: number }[]>()
      function receivedBy(id: number) {
        const list = received.get(id)
        assert.ok(list, `console ${id} is listening`)
        return list
      }
      function deliverFor(id: number) {
        return (delivery: Uint8Array, from: number) => {
          receivedBy(id).push({ bytes: delivery, from })
        }
      }
      hub.join(hostId, deliverFor(hostId))
      received.set(hostId, [])
      joined.add(hostId)

      const others = [1, 2, 3]
      for (let step = 0; step < 2000; step += 1) {
        const roll = rnd()
        if (roll < 0.3) {
          const id = others[Math.floor(rnd() * others.length)]
          const was = joined.has(id)
          hub.join(id, deliverFor(id))
          if (was) {
            // Joining again keeps the console there but delivers to the new function from now on
          } else {
            joined.add(id)
            received.set(id, [])
            assert.equal(joins.at(-1), id, `join of ${id} announced at step ${step}`)
          }
        } else if (roll < 0.5) {
          const id = others[Math.floor(rnd() * others.length)]
          const was = joined.has(id)
          hub.leave(id)
          joined.delete(id)
          received.delete(id)
          if (was) {
            assert.equal(leaves.at(-1), id, `leave of ${id} announced at step ${step}`)
          }
        } else {
          const from = [...joined][Math.floor(rnd() * joined.size)]
          const to = rnd() < 0.5 ? everyone : others[Math.floor(rnd() * others.length)]
          const payload = bytes(1 + Math.floor(rnd() * 300), step)
          const before = new Map([...received].map(([id, list]) => [id, list.length]))
          hub.route(from, payload, to)
          const targets = [...joined].filter((id) => id !== from && (to === everyone || id === to))
          for (const id of joined) {
            const got = receivedBy(id)
            const expected = targets.includes(id) ? 1 : 0
            assert.equal(
              got.length - (before.get(id) ?? 0),
              expected,
              `console ${id} got ${expected} packets at step ${step} (route ${from} to ${to})`,
            )
            if (expected) {
              const last = got.at(-1)
              assert.ok(last)
              assert.equal(last.from, from)
              assert.ok(sameContent(last.bytes, payload), `console ${id}'s packet came through whole`)
            }
          }
          // Everyone but the last recipient is handed a copy; the last takes the original, to hand over if it likes
          if (targets.length > 1) {
            for (const id of targets.slice(0, -1)) {
              assert.notEqual(receivedBy(id).at(-1)?.bytes, payload, 'an early recipient gets its own copy')
            }
          }
          assert.deepEqual(
            [...hub.ids()].toSorted((x, y) => x - y),
            [...joined].toSorted((x, y) => x - y),
            'the hub knows exactly who joined',
          )
        }
      }
    })
  }

  await it('announces each join and leave exactly once over repeated churn', () => {
    const joins: number[] = []
    const leaves: number[] = []
    const hub = createLinkHub({ onJoin: (id) => joins.push(id), onLeave: (id) => leaves.push(id) })
    hub.join(hostId, unheard)
    const present = new Set<number>([hostId])
    const expectedJoins: number[] = []
    const expectedLeaves: number[] = []
    for (let round = 0; round < 50; round += 1) {
      for (const id of [1, 2, 3]) {
        hub.join(id, unheard)
        hub.join(id, unheard) // joining again says nothing
        if (!present.has(id)) {
          present.add(id)
          expectedJoins.push(id)
        }
      }
      hub.leave(2)
      hub.leave(2) // leaving twice announces once
      hub.leave(9) // nobody there: nothing
      if (present.delete(2)) {
        expectedLeaves.push(2)
      }
    }
    hub.leave(hostId) // the host is never announced, and leaves silently
    hub.leave(hostId)
    assert.deepEqual(joins, expectedJoins)
    assert.deepEqual(leaves, expectedLeaves)
    assert.ok(!hub.ids().includes(hostId))
    assert.ok(!joins.includes(hostId) && !leaves.includes(hostId))
  })

  await it('routes to nobody for a console that left, and back again when it rejoins', () => {
    const hub = createLinkHub()
    const heard: number[] = []
    function listen(id: number) {
      return () => heard.push(id)
    }
    hub.join(hostId, listen(hostId))
    hub.join(1, listen(1))
    hub.leave(1)
    hub.route(hostId, bytes(4, 1), everyone)
    assert.deepEqual(heard, [], 'the only other console left, so nobody hears')
    hub.join(1, listen(1))
    hub.route(hostId, bytes(4, 2), everyone)
    assert.deepEqual(heard, [1], 'the rejoining console hears again')
  })
})

await describe('linked DS save channel under stress', async () => {
  await it('round-trips saves of every size from blank to the 8 MB maximum', () => {
    for (const size of [0, 1, 65_535, 65_536, 65_537, 1024 * 1024, maxSaveSize]) {
      for (const kind of ['save', 'start'] as const) {
        const content = bytes(size, size)
        const message = kind === 'start' ? { content, keep: size % 2 === 0, kind } : { content, kind }
        const got: { content?: Uint8Array; keep?: boolean; kind: string }[] = []
        const take = createSaveReceiver((m) => got.push(m))
        for (const piece of toPieces(message)) {
          take(piece)
        }
        assert.equal(got.length, 1, `${kind} of ${size} bytes assembles into one message`)
        assert.equal(got[0].kind, kind)
        const expected = kind === 'start' && size === 0 ? undefined : content
        assert.ok(sameContent(got[0].content, expected), `${kind} of ${size} bytes came through whole`)
        if (kind === 'start') {
          assert.equal(got[0].keep, size % 2 === 0)
        }
      }
    }
  })

  await it('drops a save over the maximum, saying nothing', () => {
    const oversized = { content: bytes(maxSaveSize + 1, 7), kind: 'save' } as const
    assert.deepEqual(toPieces(oversized), [])
    const got: unknown[] = []
    const take = createSaveReceiver((m) => got.push(m))
    for (const piece of toPieces(oversized)) {
      take(piece)
    }
    assert.deepEqual(got, [])
  })

  await it('ignores garbage headers, and hears the next real message all the same', () => {
    const got: { kind: string }[] = []
    const take = createSaveReceiver((m) => got.push(m))
    take('not json')
    take(JSON.stringify({ kind: 'nonsense', size: 0 }))
    take(JSON.stringify({ kind: 'save', size: -1 }))
    take(JSON.stringify({ kind: 'save', size: maxSaveSize + 1 }))
    take(JSON.stringify({ kind: 'save', size: 1.5 }))
    take(JSON.stringify({ size: 4 }))
    take(bytes(2, 1)) // pieces with no valid header in front of them
    assert.deepEqual(got, [])
    take(JSON.stringify({ kind: 'want', size: 0 })) // what toPieces actually says for a want
    assert.deepEqual(got, [{ kind: 'want' }])
  })

  await it('drops a message whose pieces overrun its header, and recovers for the next', () => {
    const got: { kind: string }[] = []
    const take = createSaveReceiver((m) => got.push(m))
    take(JSON.stringify({ kind: 'save', size: 4 }))
    take(bytes(5, 1)) // more than the header said
    take(bytes(1, 2))
    assert.deepEqual(got, [], 'the overrun message is dropped whole')
    take(JSON.stringify({ kind: 'save', size: 2 }))
    take(bytes(2, 3))
    assert.equal(got.length, 1, 'the next message assembles')
  })

  await it('reassembles a hundred back-to-back saves with ArrayBuffer and Uint8Array pieces mixed', () => {
    const rnd = lcg(7)
    const got: { content?: Uint8Array; kind: string }[] = []
    const take = createSaveReceiver((m) => got.push(m))
    const wanted: { content: Uint8Array; kind: string }[] = []
    for (let i = 0; i < 100; i += 1) {
      const content = bytes(Math.floor(rnd() * 200_000), i)
      wanted.push({ content, kind: 'save' })
      for (const piece of toPieces({ content, kind: 'save' })) {
        if (typeof piece === 'string') {
          take(piece)
        } else {
          take(rnd() < 0.5 ? piece : new Uint8Array(piece).buffer)
        }
      }
    }
    assert.equal(got.length, wanted.length, 'every message arrived')
    for (const [at, message] of got.entries()) {
      assert.ok(sameContent(message.content, wanted[at].content), `message ${at} came through whole`)
    }
  })
})

await describe('the emulator netpacket bridge', async () => {
  await it('delegates to the exports a linked core provides', () => {
    const calls: string[] = []
    const module = {
      _netpacket_connected: (id: number) => calls.push(`connected:${id}`),
      _netpacket_disconnected: (id: number) => calls.push(`disconnected:${id}`),
      _netpacket_frame_count: () => 42,
      _netpacket_start: (id: number) => calls.push(`start:${id}`),
      netpacketReceive: (b: Uint8Array, from: number) => calls.push(`receive:${from}:${b.length}`),
      netpacketStats: { waitMs: 17 },
    }
    const link = getNetpacket(module)
    link.start(2)
    link.connected(1)
    link.disconnected(1)
    assert.equal(link.receive(bytes(10, 5), 1), true)
    assert.equal(link.frames(), 42)
    assert.equal(link.waitMs(), 17)
    assert.deepEqual(calls, ['start:2', 'connected:1', 'disconnected:1', 'receive:1:10'])
  })

  await it('reads sane numbers and a refused receive from a module that lacks them', () => {
    const link = getNetpacket({})
    assert.equal(link.frames(), 0)
    assert.equal(link.waitMs(), 0)
    assert.equal(link.receive(bytes(4, 1), 0), false)
    assert.equal(link.start(0), undefined)
    assert.equal(link.connected(0), undefined)
  })
})
