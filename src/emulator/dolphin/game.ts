import { attemptAsync, withTimeout } from 'es-toolkit'
import type { DolphinEvents, DolphinHostButton, DolphinPlayer, DolphinStartOptions } from './dolphin-embed.js'
import { DolphinStartError } from './start-error.ts'
import { DolphinUnsupportedError } from './unsupported-error.ts'

export { DolphinStartError } from './start-error.ts'
export { DolphinUnsupportedError } from './unsupported-error.ts'

// A GameCube or Wii game in the Dolphin web player: the player's frame and its commands, with what the app needs to
// know of it, such as whether it's running. One player runs one game: once it's exited, its frame is let go, and the
// next game gets a frame of its own

/** What's used of the player, so a test can stand in for it */
export type DolphinPlayerLike = Pick<
  DolphinPlayer,
  | 'dispose'
  | 'getSaves'
  | 'listGames'
  | 'loadState'
  | 'on'
  | 'pause'
  | 'ready'
  | 'removeGame'
  | 'resume'
  | 'saveState'
  | 'screenshot'
  | 'setHostInput'
  | 'setSpeedLimit'
  | 'setVolume'
  | 'start'
  | 'stop'
>

export type DolphinStatus = 'exited' | 'initial' | 'paused' | 'running' | 'starting'

export interface DolphinGameEvents {
  /** The game stopped by itself once it had started: Dolphin crashed, or lost its graphics */
  onCrash?: (error: DolphinStartError) => void
  /** A key or button the app asked for (setHostInput) was pressed in the frame, also while paused */
  onInput?: (input: DolphinEvents['input']) => void
  /**
   * The player's own files (`player`, before it's ready) or the game's (`game`, fetched into its storage the first
   * time it's played on this browser), as they download. `total` is unknown for files sent compressed
   */
  onProgress?: (what: 'game' | 'player', loaded: number, total: number | undefined) => void
  /** No picture yet, `seconds` after the start: the game may be slow or stuck, and goes on */
  onStalled?: (seconds: number, log: string[]) => void
  /** Whether the snapshot the game was started from was loaded: if not, it started from the beginning */
  onStateLoaded?: (ok: boolean) => void
  onStats?: (stats: { fps: number; speed: number; vps: number }) => void
  /** Other games were removed from the player's storage, which was full, to make room for this one */
  onStorageFreed?: (removed: string[]) => void
}

// How long the player is given to shut Dolphin down before its frame is removed all the same: it asks a Wii game to
// finish first, and ends one that doesn't after 4 s, then waits for it to stop
const stopTimeoutMs = 25_000
// How long Dolphin is waited for to shut down after a boot that failed, before its game is removed from its storage
const forgetTimeoutMs = 5000
// How long a picture of the game may take
const screenshotTimeoutMs = 3000

/** The browser refused to store the game: the player's storage is full */
function isStorageFull(error: unknown) {
  return error instanceof Error && /quota/iu.test(error.message)
}

/** The start's options with buffers of their own: the player is handed them, which empties the ones given */
function copyStartOptions(options: DolphinStartOptions): DolphinStartOptions {
  return {
    ...options,
    ...(options.saves ? { saves: options.saves.map(({ data, path }) => ({ data: structuredClone(data), path })) } : {}),
    ...(options.state ? { state: structuredClone(options.state) } : {}),
  }
}

export class DolphinGame {
  /** The running game's id, such as RMGE01 */
  gameId: string | undefined
  readonly #events: DolphinGameEvents
  // Its frame taken away
  #gone = false
  readonly #player: DolphinPlayerLike
  readonly #remove: () => void
  #status: DolphinStatus = 'initial'

  /** `remove` takes the player's frame off the page, once the game has exited */
  constructor(player: DolphinPlayerLike, remove: () => void, events: DolphinGameEvents = {}) {
    this.#player = player
    this.#remove = remove
    this.#events = events
    player.on('progress', ({ loaded, phase, total }) =>
      events.onProgress?.(phase === 'player' ? 'player' : 'game', loaded, total || undefined),
    )
    player.on('stats', (stats) => events.onStats?.(stats))
    player.on('stalled', ({ log, seconds }) => {
      if (this.#status === 'starting') {
        events.onStalled?.(seconds, log)
      }
    })
    player.on('stateLoaded', ({ ok }) => events.onStateLoaded?.(ok))
    player.on('input', (input) => events.onInput?.(input))
    player.on('error', ({ log, message, phase }) =>
      this.#stopped(new DolphinStartError(message, { boot: phase === 'boot', log })),
    )
    player.on('stopped', ({ code }) => this.#stopped(new DolphinStartError(`Dolphin stopped (${code})`)))
  }

  getStatus() {
    return this.#status
  }

  /** Whether the game has started and not exited: running, or paused */
  isStarted() {
    return this.#status === 'running' || this.#status === 'paused'
  }

  /**
   * Starts the game once the player has loaded, and resolves once it shows its first picture. When the player's
   * storage is too full to keep the game, the other games it keeps are removed and the start is tried again
   */
  async start(options: DolphinStartOptions) {
    if (this.#status !== 'initial') {
      throw new Error(`The game can't start: it is ${this.#status}`)
    }
    const { unsupported } = await this.#player.ready()
    if (unsupported.length > 0) {
      throw new DolphinUnsupportedError(unsupported)
    }
    this.#status = 'starting'
    // What the player says first: the game runs, or Dolphin failed. Never rejected, so a start that fails on its own
    // leaves nothing unanswered behind it. A boot that fails says so (with Dolphin's log), then that it stopped
    const offs: (() => void)[] = []
    const running = new Promise<DolphinStartError | string>((resolve) => {
      offs.push(
        this.#player.on('running', ({ gameId }) => resolve(gameId)),
        this.#player.on('error', ({ log, message, phase }) =>
          resolve(new DolphinStartError(message, { boot: phase !== 'running', log })),
        ),
        this.#player.on('stopped', ({ code }) =>
          resolve(new DolphinStartError(`Dolphin stopped (${code}) before the game started`, { boot: true })),
        ),
      )
    })
    // Dolphin shut down, which it does after a boot that failed
    const stopped = new Promise<void>((resolve) => {
      offs.push(this.#player.on('stopped', () => resolve()))
    })
    try {
      await this.#startPlayer(options)
      const result = await running
      if (result instanceof DolphinStartError) {
        if (result.boot) {
          await this.#forgetGame(options.game.name, stopped)
        }
        throw result
      }
      this.gameId = result
    } catch (error) {
      this.#status = 'initial'
      throw error
    } finally {
      for (const off of offs) {
        off()
      }
    }
    this.#status = 'running'
    return this.gameId
  }

  async pause() {
    if (this.#status === 'running') {
      await this.#player.pause()
      this.#status = 'paused'
    }
  }

  async resume() {
    if (this.#status === 'paused') {
      await this.#player.resume()
      this.#status = 'running'
    }
  }

  /** A save state of the whole console, which only this build of the player loads */
  async saveState() {
    this.#assertStarted()
    return new Uint8Array(await this.#player.saveState())
  }

  /** Resolves once the state is loaded, and rejects if Dolphin couldn't load it (damaged, or from another build) */
  async loadState(state: Uint8Array) {
    this.#assertStarted()
    await this.#player.loadState(new Uint8Array(state).buffer)
  }

  /** The game's own save, as its files */
  async getSaves() {
    this.#assertStarted()
    const { files } = await this.#player.getSaves()
    return files
  }

  /** A picture of the game: its next frame, or its last one while paused. Nothing when none comes in time */
  async screenshot(timeoutMs = screenshotTimeoutMs) {
    if (!this.isStarted()) {
      return
    }
    const [, picture] = await attemptAsync(() => withTimeout(() => this.#player.screenshot(), timeoutMs))
    return picture ?? undefined
  }

  /** The keys (KeyboardEvent.code) and controller buttons the app wants rather than the game: each is onInput */
  async setHostInput(input: { buttons: DolphinHostButton[]; keys: string[] }) {
    await this.#player.setHostInput(input)
  }

  /** From 0 to 100 */
  async setVolume(volume: number) {
    if (this.isStarted()) {
      await this.#player.setVolume(Math.round(Math.min(100, Math.max(0, volume))))
    }
  }

  /** On: the game's own speed. Off: as fast as the computer can */
  async setSpeedLimit(on: boolean) {
    if (this.isStarted()) {
      await this.#player.setSpeedLimit(on)
    }
  }

  /**
   * Shuts Dolphin down and takes its frame away, which a player that doesn't answer has done all the same. A game still
   * starting is stopped too
   */
  async exit() {
    if (this.#gone) {
      return
    }
    this.#gone = true
    // A game that crashed has nothing left to stop
    const stopping = this.#status !== 'initial' && this.#status !== 'exited'
    this.#status = 'exited'
    if (stopping) {
      await attemptAsync(() => withTimeout(() => this.#player.stop(), stopTimeoutMs))
    }
    this.#player.dispose()
    this.#remove()
  }

  async #startPlayer(options: DolphinStartOptions) {
    try {
      await this.#player.start(copyStartOptions(options))
    } catch (error) {
      if (!isStorageFull(error)) {
        throw error
      }
      const removed = await this.#makeRoom(options.game.name)
      if (removed.length === 0) {
        throw error
      }
      this.#events.onStorageFreed?.(removed)
      await this.#player.start(copyStartOptions(options))
    }
  }

  /**
   * Takes a game that couldn't boot out of the player's storage, once Dolphin has shut down (it won't remove the game
   * it's playing): the file isn't one it can run, and a fixed one downloads afresh
   */
  async #forgetGame(name: string | undefined, stopped: Promise<void>) {
    if (!name) {
      return
    }
    await attemptAsync(() => withTimeout(() => stopped, forgetTimeoutMs))
    await attemptAsync(() => this.#player.removeGame(name))
  }

  /** Removes every game the player keeps but `keep`, and says which it removed */
  async #makeRoom(keep: string | undefined) {
    const { games } = await this.#player.listGames()
    const removed: string[] = []
    for (const { name } of games) {
      if (name !== keep) {
        const [, gone] = await attemptAsync(() => this.#player.removeGame(name))
        if (gone) {
          removed.push(name)
        }
      }
    }
    return removed
  }

  #assertStarted() {
    if (!this.isStarted()) {
      throw new Error(`The game isn't running: it is ${this.#status}`)
    }
  }

  // Stopped of itself while it ran: said, so the game can be put away as one that failed
  #stopped(error: DolphinStartError) {
    if (this.isStarted()) {
      this.#status = 'exited'
      this.#events.onCrash?.(error)
    }
  }
}
