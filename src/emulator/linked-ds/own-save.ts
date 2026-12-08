import { attemptAsync } from 'es-toolkit'
import { client, parseResponse } from '#@/api/client.ts'
import { saveQueue } from '#@/emulator/save-queue.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { fetchBytes } from '#@/utils/client/fetch-file.ts'
import { getLinkedKind, getLinkedKindOfCore, type LinkedSaveKind } from './kinds.ts'
import { maxSaveSize, openSaveLink } from './save-link.ts'

// A player's own save of a linked game, read and kept with their own session: the host's for their console, and
// each friend's, in their own browser, for theirs (see save-link.ts)

/** The save a player's console starts from, and their own emulator's save it's kept like as well, when they have one */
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
  return await fetchBytes(getFileUrl(fileId), { what: 'the save' })
}

/** The player's newest save of game `rom` with any of `cores` */
async function newestOf(cores: string[], rom: string) {
  let found: Awaited<ReturnType<typeof newest>> | undefined
  for (const save of await Promise.all(cores.map((core) => newest(core, rom)))) {
    if (save && (!found || Date.parse(save.createdAt) > Date.parse(found.createdAt))) {
      found = save
    }
  }
  return found
}

/**
 * The save of game `rom` a player's console starts from: their save with the linked emulator's own kind (`kind.core`),
 * or their save with the emulator they play the console's games with (`ownCore`), when it keeps the same save another
 * way and it's newer. One who plays them with the linked emulator itself (melonDS DS, played alone too) may have
 * played with any of those before: their newest save with one is taken. Throws when one can't be read: started blank,
 * the console's save would become their newest
 */
export async function loadLinkedSave(rom: string, kind: LinkedSaveKind, ownCore?: string): Promise<LinkedSave> {
  let likeCores: string[] = []
  if (ownCore && getLinkedKindOfCore(ownCore)) {
    likeCores = [...kind.likeCores]
  } else if (ownCore && kind.likeCores.has(ownCore)) {
    likeCores = [ownCore]
  }
  const [linked, theirs] = await Promise.all([newest(kind.core, rom), newestOf(likeCores, rom)])
  const like = theirs ? { content: await read(theirs.fileId, theirs.size), core: theirs.core } : undefined
  if (like && theirs && (!linked || Date.parse(theirs.createdAt) > Date.parse(linked.createdAt))) {
    const plain = kind.fromLike(like.content)
    if (plain) {
      return { content: plain, like }
    }
  }
  return { content: linked ? await read(linked.fileId, linked.size) : undefined, like }
}

/**
 * Keeps a linked console's save of game `rom` in the player's account, through the save queue: as the linked
 * emulator's kind, and as their own emulator's when they have a save with it to make it like
 */
export async function keepLinkedSave(
  rom: string,
  content: Uint8Array<ArrayBuffer>,
  { kind, like }: { kind: LinkedSaveKind; like?: LinkedSave['like'] },
) {
  const kept = [saveQueue.save({ core: kind.core, file: new Blob([content]), fileType: kind.type, rom, type: 'game' })]
  const theirs = like ? kind.toLike(content, like.content) : undefined
  if (like && theirs) {
    kept.push(
      saveQueue.save({
        core: like.core,
        file: new Blob([new Uint8Array(theirs)]),
        fileType: kind.likeType,
        rom,
        type: 'game',
      }),
    )
  }
  await Promise.all(kept)
}

// How long a friend leaving waits for their console's last save
const lastSaveWithin = 2000

/**
 * A friend's side of their console's save, over `connection` to it (see save-link.ts): their save of game `rom`, from
 * their account, is sent for the console to start from, and the console's saves are kept in their account. With no
 * `rom` (the game isn't in their library), a console whose games aren't linked, or a save that can't be read, the
 * console starts blank and nothing is kept. Only this connection's console is heard, and only for this game
 */
export function bringOwnSave(
  connection: RTCPeerConnection,
  { ownCore, platform, rom: ownRom }: { ownCore?: string; platform: string; rom?: string },
) {
  const kind = getLinkedKind(platform)?.save
  const rom = kind ? ownRom : undefined
  const loading =
    rom && kind ? attemptAsync(() => loadLinkedSave(rom, kind, ownCore)) : Promise.resolve([undefined, undefined])
  let like: LinkedSave['like']
  let keep = false
  let lastSave: (() => void) | undefined
  const link = openSaveLink(connection, (message) => {
    if (message.kind !== 'save' || !keep || !rom || !kind) {
      return
    }
    // oxlint-disable-next-line typescript/no-floating-promises -- the queue keeps what it can't upload yet
    attemptAsync(() => keepLinkedSave(rom, new Uint8Array(message.content), { kind, like }))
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
