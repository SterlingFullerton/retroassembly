import { client } from '#@/api/client.ts'
import { shrinkThumbnail } from './thumbnail.ts'

// Every save goes through this queue: it's kept in the browser until the server has it, so a save survives a dropped
// connection or the browser closing the tab mid-upload, and is uploaded the next time the library opens. Each save has
// an id made here, so uploading it again can't store it twice

/** A save state: a snapshot of the whole emulator */
export interface QueuedStateSave {
  core: string
  /** The emulator options that decide the machine it was made on (see machine-options.ts) */
  coreOptions?: Record<string, string>
  /** The disc in the drive, for a game on several discs */
  disc?: number
  id: string
  rom: string
  savedAt: number
  state: Blob
  thumbnail: Blob
  type: 'auto' | 'manual'
  /** The account it was made in: uploaded only while that account is signed in */
  user?: string
}

/** The game's own save, as the game wrote it: a memory card or a cartridge's battery save */
export interface QueuedGameSave {
  core: string
  file: Blob
  /** The file's extension, as the emulator names it */
  fileType: string
  id: string
  rom: string
  savedAt: number
  type: 'game'
  user?: string
}

export type QueuedSave = QueuedGameSave | QueuedStateSave

// What's given to save(): a save without the id, time and account the queue gives it
type SaveInput = QueuedSave extends infer T
  ? T extends QueuedSave
    ? Omit<T, 'id' | 'savedAt' | 'user'>
    : never
  : never

/** Where queued saves are kept: IndexedDB in the browser, memory in tests */
export interface SaveStore {
  delete: (id: string) => Promise<void>
  getAll: () => Promise<QueuedSave[]>
  put: (save: QueuedSave) => Promise<void>
}

/** Sends a save to the server; throws if it isn't stored */
export type SaveUploader = (save: QueuedSave) => Promise<void>

const databaseName = 'retroassembly-pending-saves'
// Version 1 kept one save per game, under the game's id, in "saves"; version 2 keeps every save, under its own id
const storeName = 'queue'
const oldStoreName = 'saves'

// How long the browser's store of saves may take for each thing asked of it. It can wait forever, for one when another
// tab of the library, open from an older version, blocks it from being opened; the save is then uploaded straight away
// instead of waiting for it
const storeTimeoutMs = 3000

/** Rejects if `promise` hasn't settled within `ms` */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * A random id for a save. Browsers only offer crypto.randomUUID on secure pages, so a library opened by the NAS's own
 * address over plain http, rather than its https address, makes the same kind of id from random bytes instead
 */
export function newId() {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  // Marked as a random (version 4) id, as randomUUID's are
  // eslint-disable-next-line no-bitwise -- a UUID's version is a bit field
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  // eslint-disable-next-line no-bitwise -- and so is its variant
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2)
    request.addEventListener('upgradeneeded', () => {
      const database = request.result
      const queue = database.createObjectStore(storeName, { keyPath: 'id' })
      if (!database.objectStoreNames.contains(oldStoreName)) {
        return
      }
      // Saves left from before are moved over as auto saves
      const old = request.transaction?.objectStore(oldStoreName).getAll()
      old?.addEventListener('success', () => {
        for (const save of old.result as Omit<QueuedSave, 'id' | 'type'>[]) {
          queue.put({ ...save, id: newId(), type: 'auto' })
        }
        database.deleteObjectStore(oldStoreName)
      })
    })
    request.addEventListener('success', () => resolve(request.result))
    request.addEventListener('error', () => reject(new Error(request.error?.message ?? 'IndexedDB request failed')))
    // Another tab has it open at an older version, and the upgrade waits for that tab to close
    request.addEventListener('blocked', () => reject(new Error('IndexedDB is blocked by another tab')))
  })
}

async function runInStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(database.transaction(storeName, mode).objectStore(storeName))
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(new Error(request.error?.message ?? 'IndexedDB request failed')))
    })
  } finally {
    database.close()
  }
}

export const indexedDBSaveStore: SaveStore = {
  async delete(id) {
    await runInStore('readwrite', (store) => store.delete(id))
  },
  getAll: () => runInStore<QueuedSave[]>('readonly', (store) => store.getAll()),
  async put(save) {
    await runInStore('readwrite', (store) => store.put(save))
  },
}

async function postSave(save: QueuedSave) {
  // How long ago it was made: one that waited to upload keeps its place among the game's saves, rather than becoming
  // the newest when it arrives. Sent as an age, not a time, so a device's clock being wrong doesn't matter
  const savedAgo = String(Math.max(0, Date.now() - save.savedAt))
  if (save.type === 'game') {
    const { core, file, fileType, id, rom } = save
    return await client.game_saves.$post({ form: { clientId: id, core, file, fileType, rom, savedAgo } })
  }
  const { core, coreOptions, disc, id, rom, state, type } = save
  // Made small as it's sent, so one kept waiting from before is too
  const thumbnail = await shrinkThumbnail(save.thumbnail)
  const form = {
    clientId: id,
    core,
    rom,
    savedAgo,
    state,
    thumbnail,
    type,
    ...(coreOptions ? { coreOptions: JSON.stringify(coreOptions) } : {}),
    ...(disc ? { disc: String(disc) } : {}),
  }
  return await client.states.$post({ form })
}

/** An upload the server answered with a failure, by its status */
export class SaveUploadError extends Error {
  status: number
  constructor(status: number) {
    super(`Failed to upload the save: ${status}`)
    this.name = 'SaveUploadError'
    this.status = status
  }
}

export async function uploadSaveToServer(save: QueuedSave) {
  const response = await postSave(save)
  if (!response.ok) {
    throw new SaveUploadError(response.status)
  }
}

// The answers that would be the same however often the save was sent: a game the server no longer has, a save it
// can't read or one too large for it
const finalRefusals = new Set([400, 404, 413, 422])
// Storage full, which the player can change by deleting saves
const storageFull = 507

/**
 * Whether the server would refuse this save every time, so it isn't kept to be sent again. With the player's storage
 * full, a snapshot they made by hand is let go too: they're told it failed and can make another once there's room,
 * where keeping each one would pile them up in the browser, all sent again every minute. The newest automatic
 * snapshot and the game's own save are kept, one of each, to go up once there's room
 */
function isRefusedForGood(error: unknown, save: QueuedSave) {
  if (!(error instanceof SaveUploadError)) {
    return false
  }
  return finalRefusals.has(error.status) || (error.status === storageFull && save.type === 'manual')
}

/** How a queue tries again to upload the saves it kept, while the page is open */
export interface SaveRetry {
  /** How long to wait before each try, the last repeated for as long as any is left */
  delaysMs: number[]
  /** Calls `run` after `ms`: setTimeout, unless a test stands in for it */
  later?: (run: () => void, ms: number) => unknown
}

// While the server is away, as it is for a minute as a new version starts, kept saves are tried again soon, then less
// often, for as long as the page is open
const serverRetry: SaveRetry = { delaysMs: [5000, 15_000, 30_000, 60_000] }

export function createSaveQueue(
  givenStore: SaveStore = indexedDBSaveStore,
  upload: SaveUploader = uploadSaveToServer,
  { retry, timeoutMs = storeTimeoutMs }: { retry?: SaveRetry; timeoutMs?: number } = {},
) {
  // Each thing asked of the store gives up after a while, rather than holding the save up
  const store: SaveStore = {
    delete: (id) => withTimeout(givenStore.delete(id), timeoutMs, 'The save store took too long'),
    getAll: () => withTimeout(givenStore.getAll(), timeoutMs, 'The save store took too long'),
    put: (save) => withTimeout(givenStore.put(save), timeoutMs, 'The save store took too long'),
  }

  async function remove(save: QueuedSave) {
    try {
      await store.delete(save.id)
    } catch {}
  }

  // The account signed in. A save is kept under it, so one left waiting when its player signed out is never uploaded
  // into another account signed in on the same browser later
  let user: string | undefined
  function setUser(id: string | undefined) {
    user = id
  }
  // Saves from before saves were kept under an account belong to whoever signs in
  function isMine(save: QueuedSave) {
    return save.user === undefined || save.user === user
  }

  async function uploadOrDrop(queued: QueuedSave) {
    try {
      await upload(queued)
    } catch (error) {
      if (isRefusedForGood(error, queued)) {
        await remove(queued)
      }
      throw error
    }
    await remove(queued)
  }

  /**
   * Queues a save and uploads it. Only the newest auto save of a game, and the newest of its own saves, are worth
   * keeping, so older ones waiting to upload are dropped; manual saves are all kept. If the upload fails, the save stays
   * queued and the error is thrown.
   */
  async function save(input: SaveInput) {
    const queued: QueuedSave = { ...input, id: newId(), savedAt: Date.now(), user }
    // Kept first, before anything else, so a tab closed right after a save on hide still has it
    try {
      await store.put(queued)
    } catch {}
    if (queued.type !== 'manual') {
      try {
        const waiting = await store.getAll()
        const older = waiting.filter(
          (waiting) =>
            waiting.type === queued.type &&
            waiting.rom === queued.rom &&
            (waiting.type === 'auto' || waiting.core === queued.core) &&
            waiting.id !== queued.id &&
            waiting.user === queued.user,
        )
        await Promise.all(older.map((old) => remove(old)))
      } catch {}
    }
    try {
      await uploadOrDrop(queued)
    } catch (error) {
      if (!isRefusedForGood(error, queued)) {
        retryLater()
      }
      throw error
    }
    return queued
  }

  // One upload of what's waiting at a time: a try that starts while one runs waits for it, then goes over what's left
  let last: Promise<unknown> = Promise.resolve()
  async function uploadWaiting() {
    let waiting: QueuedSave[]
    try {
      waiting = await store.getAll()
    } catch {
      return { left: 0, uploaded: 0 }
    }
    let uploaded = 0
    let left = 0
    for (const queued of waiting.filter((queued) => isMine(queued)).toSorted((a, b) => a.savedAt - b.savedAt)) {
      try {
        await uploadOrDrop(queued)
        uploaded += 1
      } catch (error) {
        if (!isRefusedForGood(error, queued)) {
          left += 1
        }
      }
    }
    return { left, uploaded }
  }
  async function afterLast(previous: Promise<unknown>) {
    try {
      await previous
    } catch {}
    return await uploadWaiting()
  }
  function drain() {
    const run = afterLast(last)
    last = run
    return run
  }

  // Trying again: the next try's place among the delays, and whether one is due
  let tries = 0
  let due = false
  function retryLater() {
    if (!retry || due || retry.delaysMs.length === 0) {
      return
    }
    due = true
    const ms = retry.delaysMs[Math.min(tries, retry.delaysMs.length - 1)]
    tries += 1
    const later = retry.later ?? ((run: () => void, wait: number) => setTimeout(run, wait))
    // oxlint-disable-next-line typescript/no-floating-promises -- tryAgain answers for its own failures
    later(tryAgain, ms)
  }
  async function tryAgain() {
    due = false
    const { left } = await drain()
    if (left > 0) {
      retryLater()
    } else {
      tries = 0
    }
  }

  /** Uploads every save of the signed-in account still waiting, oldest first. Returns how many it uploaded */
  async function flush() {
    const { left, uploaded } = await drain()
    if (left > 0) {
      retryLater()
    }
    return uploaded
  }

  return { flush, save, setUser }
}

export const saveQueue = createSaveQueue(indexedDBSaveStore, uploadSaveToServer, { retry: serverRetry })

// Back online, what's waiting is tried at once rather than at the next try
globalThis.addEventListener?.('online', () => {
  // oxlint-disable-next-line typescript/no-floating-promises -- flush answers for its own failures
  saveQueue.flush()
})
