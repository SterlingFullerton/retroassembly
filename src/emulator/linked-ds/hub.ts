// The packets of a linked DS game, passed from console to console. Each console has an id, 0 for the host's own and 1
// to 3 for the others; a packet goes to one of them, or to every other one (`everyone`), as the emulator addresses it.
// The host's emulator is told as each other console joins or leaves, so it neither waits for one that isn't there nor
// leaves out one that is

/** The address of a packet for every console but the one sending it */
export const everyone = 0xff_ff

/** The id of the host's own console */
export const hostId = 0

/** Where a console's packets are delivered: the bytes, which may be taken over, and the console they came from */
export type Deliver = (bytes: Uint8Array, from: number) => void

export interface LinkHub {
  /** The consoles there now, by id */
  ids: () => number[]
  join: (id: number, deliver: Deliver) => void
  leave: (id: number) => void
  /** Passes on a packet from console `from` to console `to`, or to everyone else */
  route: (from: number, bytes: Uint8Array, to: number) => void
}

export function createLinkHub({
  onJoin,
  onLeave,
}: {
  /** A console other than the host's joined */
  onJoin?: (id: number) => void
  /** A console other than the host's left */
  onLeave?: (id: number) => void
} = {}): LinkHub {
  const consoles = new Map<number, Deliver>()

  function join(id: number, deliver: Deliver) {
    const joined = !consoles.has(id)
    consoles.set(id, deliver)
    if (joined && id !== hostId) {
      onJoin?.(id)
    }
  }

  function leave(id: number) {
    if (consoles.delete(id) && id !== hostId) {
      onLeave?.(id)
    }
  }

  function route(from: number, bytes: Uint8Array, to: number) {
    const targets =
      to === everyone
        ? [...consoles].filter(([id]) => id !== from)
        : [...consoles].filter(([id]) => id === to && id !== from)
    // Each console but the last gets a copy: a delivery may hand the bytes over to another thread
    for (const [index, [, deliver]] of targets.entries()) {
      deliver(index === targets.length - 1 ? bytes : new Uint8Array(bytes), from)
    }
  }

  function ids() {
    return [...consoles.keys()]
  }

  return { ids, join, leave, route }
}
