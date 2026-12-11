// The packets of a linked console whose emulator runs on a thread of its own, passed between the game page's port and
// the emulator's memory by a worker, so that none waits for the frame's own thread. A browser may run a frame on the
// thread of the page that shows it (Firefox does, for a frame on the page's site), and there that thread runs the
// host's console: a packet that waited for it between two of the host's frames came too late for the game, which
// called it a communication error. The emulator keeps two queues in its memory, described where they're made
// (retroassembly-custom-cores' RetroArch patch): the worker writes the packets the port brings into one and wakes the
// emulator, and sends the port the packets it finds in the other, woken by the emulator in turn

/** Whether this browser can run the worker: it sleeps on the emulator's memory while it listens to the port */
export function canRelay() {
  return typeof Atomics.waitAsync === 'function'
}

// The worker's script, on its own for its test to run. A queue, from its address: bytes written, bytes read, its data's size and its writers' lock, 32
// bits each, then its data. A packet in it: its length and the other console's id, 16 bits each, then its bytes,
// filled out to a multiple of four
export const relayScript = `
let port
let i32
let u8
let inbox = 0
let outbox = 0
let attached = 0
const kept = []

function put(bytes, from) {
  const head = inbox >> 2
  const size = i32[head + 2] >>> 0
  const data = inbox + 16
  const need = 4 + ((bytes.length + 3) & ~3)
  while (Atomics.compareExchange(i32, head + 3, 0, 1) !== 0) {}
  const at = Atomics.load(i32, head) >>> 0
  const used = (at - (Atomics.load(i32, head + 1) >>> 0)) >>> 0
  const fits = bytes.length < 65536 && size - used >= need
  if (fits) {
    const start = data + (at % size)
    u8[start] = bytes.length & 255
    u8[start + 1] = bytes.length >> 8
    u8[start + 2] = from & 255
    u8[start + 3] = (from >> 8) & 255
    const body = (at + 4) % size
    const first = Math.min(bytes.length, size - body)
    u8.set(bytes.subarray(0, first), data + body)
    u8.set(bytes.subarray(first), data)
    Atomics.store(i32, head, (at + need) | 0)
  }
  Atomics.store(i32, head + 3, 0)
  if (fits) {
    Atomics.notify(i32, head)
  }
}

async function send(mine) {
  const head = outbox >> 2
  const size = i32[head + 2] >>> 0
  const data = outbox + 16
  let at = Atomics.load(i32, head + 1) >>> 0
  while (mine === attached) {
    const end = Atomics.load(i32, head) >>> 0
    while (at !== end) {
      const start = data + (at % size)
      const length = u8[start] | (u8[start + 1] << 8)
      const to = u8[start + 2] | (u8[start + 3] << 8)
      const bytes = new Uint8Array(length)
      const body = (at + 4) % size
      const first = Math.min(length, size - body)
      bytes.set(u8.subarray(data + body, data + body + first))
      bytes.set(u8.subarray(data, data + length - first), first)
      at = (at + 4 + ((length + 3) & ~3)) >>> 0
      Atomics.store(i32, head + 1, at | 0)
      port.postMessage({ bytes, to }, [bytes.buffer])
    }
    const wait = Atomics.waitAsync(i32, head, end | 0, 250)
    if (wait.async) {
      await wait.value
    }
  }
}

onmessage = ({ data }) => {
  if (data.port) {
    port = data.port
    port.onmessage = ({ data: packet }) => {
      if (inbox) {
        put(packet.bytes, packet.from)
      } else {
        kept.push(packet)
        if (kept.length > 256) {
          kept.shift()
        }
      }
    }
  } else if (data.memory) {
    i32 = new Int32Array(data.memory)
    u8 = new Uint8Array(data.memory)
    inbox = data.inbox
    outbox = data.outbox
    attached += 1
    for (const packet of kept.splice(0)) {
      put(packet.bytes, packet.from)
    }
    send(attached)
  } else {
    inbox = 0
    attached += 1
  }
}
`

export interface PacketRelay {
  /** Passes packets to and from the emulator whose memory this is, and whose queues are at these addresses */
  attach: (queues: { inbox: number; memory: SharedArrayBuffer; outbox: number }) => void
  /** Keeps the packets that arrive, the last few, for the next emulator: the one it passed them to is going */
  detach: () => void
}

/** Starts the worker, which has the port from now on */
export function startPacketRelay(port: MessagePort): PacketRelay {
  const worker = new Worker(URL.createObjectURL(new Blob([relayScript], { type: 'text/javascript' })))
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker, not a window
  worker.postMessage({ port }, [port])
  return {
    attach(queues) {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker, not a window
      worker.postMessage(queues)
    },
    detach() {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker, not a window
      worker.postMessage({})
    },
  }
}
