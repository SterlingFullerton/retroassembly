// The worker that passes a threaded console's packets (relay.ts), run here against the emulator's side of its two
// queues as RetroArch's patch has it, and the link's own account of where those queues are

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getNetpacket } from '#@/emulator/linked-ds/protocol.ts'
import { relayScript } from '#@/emulator/linked-ds/relay.ts'

const size = 1024
const inbox = 64
const outbox = inbox + 16 + size

/** Memory with the two queues in it, empty, as the emulator starts with them */
function createMemory() {
  const memory = new SharedArrayBuffer(outbox + 16 + size)
  const words = new Uint32Array(memory)
  words[inbox / 4 + 2] = size
  words[outbox / 4 + 2] = size
  return memory
}

/** The emulator's side: writes a packet into a queue, or takes the next one out */
function emulator(memory: SharedArrayBuffer) {
  // The counts of bytes written and read are unsigned; waking is by the same words, signed
  const words = new Uint32Array(memory)
  const signed = new Int32Array(memory)
  const bytes = new Uint8Array(memory)
  return {
    put(queue: number, packet: Uint8Array, peer: number) {
      const head = queue / 4
      const at = Atomics.load(words, head)
      const start = queue + 16 + (at % size)
      bytes.set([packet.length % 256, Math.trunc(packet.length / 256), peer % 256, Math.trunc(peer / 256)], start)
      for (const [index, value] of packet.entries()) {
        bytes[queue + 16 + ((at + 4 + index) % size)] = value
      }
      Atomics.store(words, head, (at + 4 + 4 * Math.ceil(packet.length / 4)) % 2 ** 32)
      Atomics.notify(signed, head)
    },
    take(queue: number) {
      const head = queue / 4
      const at = Atomics.load(words, head + 1)
      if (at === Atomics.load(words, head)) {
        return
      }
      const start = queue + 16 + (at % size)
      const length = bytes[start] + bytes[start + 1] * 256
      const peer = bytes[start + 2] + bytes[start + 3] * 256
      const packet = Uint8Array.from({ length }, (_, index) => bytes[queue + 16 + ((at + 4 + index) % size)])
      Atomics.store(words, head + 1, (at + 4 + 4 * Math.ceil(length / 4)) % 2 ** 32)
      return { packet, peer }
    },
  }
}

interface Packet {
  bytes: Uint8Array
  from?: number
  to?: number
}

/** The worker's script, run here: what it's told, and the port it's given, whose other end is the game's page */
function startWorker() {
  const sent: Packet[] = []
  const port = {
    onmessage: undefined as ((event: { data: Packet }) => void) | undefined,
    postMessage: (packet: Packet) => sent.push(packet),
  }
  const scope: { onmessage?: (event: { data: unknown }) => void } = {}
  // oxlint-disable-next-line typescript/no-implied-eval, no-new-func -- the script is the worker's, a string as it's started from
  new Function('self', relayScript.replace('onmessage =', 'self.onmessage ='))(scope)
  function tell(data: unknown) {
    scope.onmessage?.({ data })
  }
  tell({ port })
  return {
    arrive(arrived: Packet) {
      port.onmessage?.({ data: arrived })
    },
    sent,
    tell,
  }
}

function packet(length: number, first: number) {
  return Uint8Array.from({ length }, (_, index) => (first + index) % 256)
}

async function tick() {
  await new Promise((resolve) => {
    setTimeout(resolve, 20)
  })
}

await describe('the worker that passes a threaded console’s packets', async () => {
  await it('writes the packets the port brings into the inbox, in order, around the end of its ring', () => {
    const memory = createMemory()
    const side = emulator(memory)
    const worker = startWorker()
    worker.tell({ inbox, memory, outbox })
    // More than the ring holds in all, taken out as they come, so the writes wrap
    for (let round = 0; round < 40; round += 1) {
      const length = 1 + ((round * 37) % 200)
      worker.arrive({ bytes: packet(length, round), from: round % 4 })
      const taken = side.take(inbox)
      assert.deepEqual(taken?.packet, packet(length, round))
      assert.equal(taken?.peer, round % 4)
    }
    assert.equal(side.take(inbox), undefined)
    worker.tell({})
  })

  await it('drops a packet there’s no room for, and leaves the ones before it whole', () => {
    const memory = createMemory()
    const side = emulator(memory)
    const worker = startWorker()
    worker.tell({ inbox, memory, outbox })
    for (let index = 0; index < 10; index += 1) {
      worker.arrive({ bytes: packet(200, index), from: 1 })
    }
    // 204 bytes each in a ring of 1024: five fit
    for (let index = 0; index < 5; index += 1) {
      assert.deepEqual(side.take(inbox)?.packet, packet(200, index))
    }
    assert.equal(side.take(inbox), undefined)
    worker.tell({})
  })

  await it('keeps what arrives before it has an emulator, and between two', () => {
    const worker = startWorker()
    worker.arrive({ bytes: packet(8, 1), from: 0 })
    const first = createMemory()
    worker.tell({ inbox, memory: first, outbox })
    assert.deepEqual(emulator(first).take(inbox)?.packet, packet(8, 1))
    worker.tell({})
    worker.arrive({ bytes: packet(5, 9), from: 2 })
    assert.equal(emulator(first).take(inbox), undefined)
    const second = createMemory()
    worker.tell({ inbox, memory: second, outbox })
    assert.deepEqual(emulator(second).take(inbox), { packet: packet(5, 9), peer: 2 })
    worker.tell({})
  })

  await it('sends the port what the emulator writes into the outbox, woken by it', async () => {
    const memory = createMemory()
    const side = emulator(memory)
    const worker = startWorker()
    worker.tell({ inbox, memory, outbox })
    side.put(outbox, packet(3, 7), 0xff_ff)
    await tick()
    assert.deepEqual(worker.sent, [{ bytes: packet(3, 7), to: 0xff_ff }])
    // Enough, a few at a time, to go round the ring
    for (let round = 0; round < 30; round += 1) {
      side.put(outbox, packet(150, round), round % 3)
      side.put(outbox, packet(1, round), 0)
      await tick()
    }
    assert.equal(worker.sent.length, 61)
    assert.deepEqual(worker.sent.at(-2), { bytes: packet(150, 29), to: 2 })
    assert.deepEqual(worker.sent.at(-1), { bytes: packet(1, 29), to: 0 })
    worker.tell({})
  })
})

await describe('where a threaded emulator’s queues are', async () => {
  await it('says, and tells the emulator its packets go by them', () => {
    const memory = new SharedArrayBuffer(8)
    const told: number[] = []
    const link = getNetpacket({
      _netpacket_inbox: () => 1024,
      _netpacket_outbox: () => 2048,
      _netpacket_relay: (on: number) => told.push(on),
      HEAPU8: new Uint8Array(memory),
    })
    assert.deepEqual(link.queues(), { inbox: 1024, memory, outbox: 2048 })
    assert.deepEqual(told, [1])
  })

  await it('says nothing for an emulator without them, or whose memory isn’t shared', () => {
    assert.equal(getNetpacket({}).queues(), undefined)
    const told: number[] = []
    const unshared = getNetpacket({
      _netpacket_inbox: () => 1024,
      _netpacket_outbox: () => 2048,
      _netpacket_relay: (on: number) => told.push(on),
      HEAPU8: new Uint8Array(8),
    })
    assert.equal(unshared.queues(), undefined)
    assert.deepEqual(told, [])
  })
})
