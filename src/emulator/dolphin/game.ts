import { attemptAsync, withTimeout } from 'es-toolkit'
import type { DolphinPlayer, DolphinStartOptions } from './dolphin-embed.js'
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
  | 'loadState'
  | 'on'
  | 'pause'
  | 'ready'
  | 'resume'
  | 'saveState'
  | 'screenshot'
  | 'setSpeedLimit'
  | 'setVolume'
  | 'start'
  | 'stop'
>

export type DolphinStatus = 'exited' | 'initial' | 'paused' | 'running' | 'starting'

export interface DolphinGameEvents {
  /** The game stopped by itself once it had started: Dolphin crashed, or lost its graphics */
  onCrash?: (message: string) => void
  /** The game's file being fetched into the player's storage, the first time it's played on this browser */
  onProgress?: (loaded: number, total: number | undefined) => void
  onStats?: (stats: { fps: number; speed: number; vps: number }) => void
}

// How long the player is given to shut Dolphin down before its frame is removed all the same
const stopTimeoutMs = 5000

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
    player.on('progress', ({ loaded, total }) => events.onProgress?.(loaded, total || undefined))
    player.on('stats', (stats) => events.onStats?.(stats))
    player.on('error', ({ message }) => this.#stopped(message))
    player.on('stopped', ({ code }) => this.#stopped(`Dolphin stopped (${code})`))
  }

  getStatus() {
    return this.#status
  }

  /** Whether the game has started and not exited: running, or paused */
  isStarted() {
    return this.#status === 'running' || this.#status === 'paused'
  }

  /** Starts the game once the player has loaded, and resolves once it runs */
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
    // leaves nothing unanswered behind it
    const offs: (() => void)[] = []
    const running = new Promise<DolphinStartError | string>((resolve) => {
      offs.push(
        this.#player.on('running', ({ gameId }) => resolve(gameId)),
        this.#player.on('error', ({ message }) => resolve(new DolphinStartError(message))),
        this.#player.on('stopped', ({ code }) =>
          resolve(new DolphinStartError(`Dolphin stopped (${code}) before the game started`)),
        ),
      )
    })
    try {
      await this.#player.start(options)
      const result = await running
      if (result instanceof DolphinStartError) {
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

  /**
   * A picture of the game's next frame, or nothing when no frame comes in time: none does while the game is paused, so
   * one is taken before pausing
   */
  async screenshot(timeoutMs = 1000) {
    if (!this.isStarted()) {
      return
    }
    try {
      return await withTimeout(() => this.#player.screenshot(), timeoutMs)
    } catch {}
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

  /** Shuts Dolphin down and takes its frame away, which a player that doesn't answer has done all the same */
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

  #assertStarted() {
    if (!this.isStarted()) {
      throw new Error(`The game isn't running: it is ${this.#status}`)
    }
  }

  // Stopped of itself while it ran: said, so the game can be put away as one that failed
  #stopped(message: string) {
    if (this.isStarted()) {
      this.#status = 'exited'
      this.#events.onCrash?.(message)
    }
  }
}
