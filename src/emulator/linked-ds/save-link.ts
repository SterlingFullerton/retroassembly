// A linked DS console's save, passed between the console, on the host's computer, and the friend playing it, whose
// account keeps it. The friend's browser sends the save the console starts from, and the console sends its save back as
// the game writes it. Only the game's own save goes, in pieces a data channel takes, and none larger than a DS save can
// be

/** The channel saves go on, beside the others of Play together (see play-together.ts) */
export const saveChannel = { id: 3, label: 'save', options: { negotiated: true, ordered: true } }

/** The largest save passed: a DS cartridge's largest is 8 MB */
export const maxSaveSize = 8 * 1024 * 1024

// Each piece's size, well under what any browser's data channel takes in one message
const pieceSize = 64 * 1024

/**
 * What's said on the channel: `start`, from the friend, is the save the console starts from (none for a blank one) and
 * whether their account keeps the console's; `save`, from the console, its save now; `want`, from the friend, asks for
 * it, as they leave
 */
export type SaveMessage =
  | { content?: Uint8Array; keep: boolean; kind: 'start' }
  | { content: Uint8Array; kind: 'save' }
  | { kind: 'want' }

interface Header {
  keep?: boolean
  kind: SaveMessage['kind']
  size: number
}

function isHeader(value: unknown): value is Header {
  if (!value || typeof value !== 'object' || !('kind' in value) || !('size' in value)) {
    return false
  }
  const { kind, size } = value
  return (
    (kind === 'start' || kind === 'save' || kind === 'want') &&
    typeof size === 'number' &&
    Number.isInteger(size) &&
    size >= 0 &&
    size <= maxSaveSize
  )
}

/** The data channel messages that carry `message`: its header, then its save in pieces */
export function toPieces(message: SaveMessage) {
  const content = 'content' in message ? (message.content ?? new Uint8Array()) : new Uint8Array()
  if (content.length > maxSaveSize) {
    return []
  }
  const header: Header = { kind: message.kind, size: content.length }
  if (message.kind === 'start') {
    header.keep = message.keep
  }
  const pieces: (string | Uint8Array<ArrayBuffer>)[] = [JSON.stringify(header)]
  for (let at = 0; at < content.length; at += pieceSize) {
    pieces.push(new Uint8Array(content.subarray(at, at + pieceSize)))
  }
  return pieces
}

/**
 * Puts messages back together from what arrives, in order, and gives each whole one to `onMessage`. A header that isn't
 * one, or more of a save than its header said, drops what was arriving
 */
export function createSaveReceiver(onMessage: (message: SaveMessage) => void) {
  let header: Header | undefined
  let content = new Uint8Array()
  let received = 0

  function finish() {
    if (!header) {
      return
    }
    const { keep = false, kind } = header
    header = undefined
    if (kind === 'want') {
      onMessage({ kind })
    } else if (kind === 'start') {
      onMessage({ content: content.length > 0 ? content : undefined, keep, kind })
    } else {
      onMessage({ content, kind })
    }
  }

  return function take(data: unknown) {
    if (typeof data === 'string') {
      header = undefined
      let parsed: unknown
      try {
        parsed = JSON.parse(data)
      } catch {
        return
      }
      if (!isHeader(parsed)) {
        return
      }
      header = parsed
      content = new Uint8Array(parsed.kind === 'want' ? 0 : parsed.size)
      received = 0
      if (content.length === 0) {
        finish()
      }
      return
    }
    let piece: Uint8Array | undefined
    if (data instanceof ArrayBuffer) {
      piece = new Uint8Array(data)
    } else if (data instanceof Uint8Array) {
      piece = data
    }
    if (!header || !piece) {
      return
    }
    if (received + piece.length > content.length) {
      header = undefined
      return
    }
    content.set(piece, received)
    received += piece.length
    if (received === content.length) {
      finish()
    }
  }
}

/** Says and hears saves on `connection`'s save channel; `onMessage` is given each message from the other end */
export function openSaveLink(connection: RTCPeerConnection, onMessage: (message: SaveMessage) => void) {
  const channel = connection.createDataChannel(saveChannel.label, { ...saveChannel.options, id: saveChannel.id })
  channel.binaryType = 'arraybuffer'
  const take = createSaveReceiver(onMessage)
  channel.addEventListener('message', (event: MessageEvent<unknown>) => take(event.data))
  const opened = new Promise<void>((resolve) => {
    if (channel.readyState === 'open') {
      resolve()
    }
    channel.addEventListener('open', () => resolve(), { once: true })
  })
  return {
    close() {
      channel.close()
    },
    /** Resolves once what's been said has left, or after `ms` */
    async drained(ms = 2000) {
      const until = Date.now() + ms
      while (channel.readyState === 'open' && channel.bufferedAmount > 0 && Date.now() < until) {
        await new Promise((resolve) => {
          setTimeout(resolve, 50)
        })
      }
    },
    /** Resolves once the other end is there to hear */
    opened,
    /** Says `message`, once the channel is open; false when it isn't */
    send(message: SaveMessage) {
      if (channel.readyState !== 'open') {
        return false
      }
      for (const piece of toPieces(message)) {
        if (typeof piece === 'string') {
          channel.send(piece)
        } else {
          channel.send(piece)
        }
      }
      return true
    },
  }
}

export type SaveLink = ReturnType<typeof openSaveLink>

/** Whether a save is all one byte: what a game that's written nothing yet has */
export function isBlankSave(content: Uint8Array) {
  return content.every((byte) => byte === content[0])
}

export function isSameSave(a: Uint8Array, b: Uint8Array | undefined) {
  return a === b || (b !== undefined && a.length === b.length && a.every((byte, index) => byte === b[index]))
}
