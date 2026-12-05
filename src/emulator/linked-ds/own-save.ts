import { attemptAsync } from 'es-toolkit'
import { client, parseResponse } from '#@/api/client.ts'
import { saveQueue } from '#@/emulator/save-queue.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { desmumeCores, dsvFromSave, linkedSaveCore, linkedSaveType, saveFromDsv } from './ds-save.ts'
import { maxSaveSize, openSaveLink } from './save-link.ts'

// A player's own save of a linked DS game, read and kept with their own session: the host's for their console, and
// each friend's, in their own browser, for theirs (see save-link.ts)

/** The save a player's console starts from, and their DeSmuME save it's kept like as well, when they have one */
export interface LinkedSave {
  content?: Uint8Array
  like?: { content: Uint8Array; core: string }
}

async function newest(core: string, rom: string) {
  const [save] = await parseResponse(client.game_saves.$get({ query: { core, rom } }))
  return save
}

async function read(fileId: string, size: number) {
  if (size > maxSaveSize) {
    throw new Error('The save is too large')
  }
  const response = await fetch(getFileUrl(fileId))
  if (!response.ok) {
    throw new Error(`${response.status}`)
  }
  return new Uint8Array(await response.arrayBuffer())
}

/**
 * The save of game `rom` a player's console starts from: their melonDS save, or their save with a DeSmuME, when they
 * play DS games with one (`ownCore`) and it's newer. Throws when one can't be read: started blank, the console's save
 * would become their newest
 */
export async function loadLinkedSave(rom: string, ownCore?: string): Promise<LinkedSave> {
  const melonDS = await newest(linkedSaveCore, rom)
  const theirs = ownCore && desmumeCores.has(ownCore) ? await newest(ownCore, rom) : undefined
  const like = theirs ? { content: await read(theirs.fileId, theirs.size), core: theirs.core } : undefined
  if (like && theirs && (!melonDS || Date.parse(theirs.createdAt) > Date.parse(melonDS.createdAt))) {
    const plain = saveFromDsv(like.content)
    if (plain) {
      return { content: plain, like }
    }
  }
  return { content: melonDS ? await read(melonDS.fileId, melonDS.size) : undefined, like }
}

/**
 * Keeps a linked console's save of game `rom` in the player's account, through the save queue: as melonDS's, and as
 * their DeSmuME's when they have a save with one to make it like
 */
export async function keepLinkedSave(rom: string, content: Uint8Array<ArrayBuffer>, like?: LinkedSave['like']) {
  const kept = [
    saveQueue.save({ core: linkedSaveCore, file: new Blob([content]), fileType: linkedSaveType, rom, type: 'game' }),
  ]
  const dsv = like ? dsvFromSave(content, like.content) : undefined
  if (like && dsv) {
    kept.push(saveQueue.save({ core: like.core, file: new Blob([dsv]), fileType: 'dsv', rom, type: 'game' }))
  }
  await Promise.all(kept)
}

// How long a friend leaving waits for their console's last save
const lastSaveWithin = 2000

/**
 * A friend's side of their console's save, over `connection` to it (see save-link.ts): their save of game `rom`, from
 * their account, is sent for the console to start from, and the console's saves are kept in their account. With no
 * `rom` (the game isn't in their library) or a save that can't be read, the console starts blank and nothing is kept.
 * Only this connection's console is heard, and only for this game
 */
export function bringOwnSave(connection: RTCPeerConnection, { ownCore, rom }: { ownCore?: string; rom?: string }) {
  const loading = rom ? attemptAsync(() => loadLinkedSave(rom, ownCore)) : Promise.resolve([undefined, undefined])
  let like: LinkedSave['like']
  let keep = false
  let lastSave: (() => void) | undefined
  const link = openSaveLink(connection, (message) => {
    if (message.kind !== 'save' || !keep || !rom) {
      return
    }
    // oxlint-disable-next-line typescript/no-floating-promises -- the queue keeps what it can't upload yet
    attemptAsync(() => keepLinkedSave(rom, new Uint8Array(message.content), like))
    lastSave?.()
  })
  const kept = (async () => {
    const [, found] = await loading
    keep = Boolean(rom && found)
    like = found?.like
    await link.opened
    link.send({ content: found?.content, keep, kind: 'start' })
    return keep
  })()
  return {
    /** Asks the console for its save as the friend leaves, and waits a moment for it */
    async finish() {
      if (!keep || !link.send({ kind: 'want' })) {
        return
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, lastSaveWithin)
        lastSave = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    },
    /** Whether the friend's account keeps the console's save, once that's known */
    kept,
  }
}
