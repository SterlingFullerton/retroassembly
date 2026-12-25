// The types of dolphin-embed.js, the Dolphin web player's own module for the page that shows it (protocol 2), copied as
// the player's build ships it: a unit test checks the copy against the one in src/assets/cores/dolphin_player.zip. Its
// messages are described in the player's EMBEDDING.md

export interface DolphinSaveFile {
  data: ArrayBuffer
  /** Relative to Dolphin's User folder: under Wii/title/ or GC/ */
  path: string
}

export interface DolphinSettings {
  config?: string[]
  lateReadbacks?: boolean
  shaders?: '' | 'skip' | 'uber'
  speedLimit?: boolean
  threading?: '' | 'deterministic' | 'dual' | 'single'
  volume?: number
  wiimoteExtension?: 'none' | 'nunchuk'
}

export interface DolphinStartOptions {
  game: { name?: string; size?: number; url: string }
  saves?: DolphinSaveFile[]
  settings?: DolphinSettings
  state?: ArrayBuffer
}

export interface DolphinHello {
  finished: boolean
  protocol: number
  ready: boolean
  running: boolean
  /** What the browser lacks to run the player, if anything */
  unsupported: string[]
}

/** A game kept in the player's storage: its name, size in bytes, and when it was stored (ms) */
export interface DolphinStoredGame {
  name: string
  size: number
  stored: number
}

/** A key (KeyboardEvent.code) or controller button (standard layout index, or a list held together) */
export type DolphinHostButton = number | number[]

export interface DolphinEvents {
  /** The game is over. Phase 'boot': it couldn't be started (`stopped` follows) */
  error: { log?: string[]; message: string; phase?: 'boot' | 'running' }
  /** A host key or button set with setHostInput was pressed, also while paused */
  input: { button: DolphinHostButton } | { key: string }
  paused: Record<string, never>
  /** Phase 'player': the player's own files, before `ready`. 'download': the game. `total` 0 when unknown */
  progress: { loaded: number; phase: 'download' | 'player'; total: number }
  ready: { protocol: number }
  resumed: Record<string, never>
  /** The game shows its first picture */
  running: { gameId: string }
  /** No picture yet, `seconds` after the start: the game goes on, and `running` may still come */
  stalled: { log: string[]; seconds: number }
  /** Whether the state given to start() was loaded; if not, the game starts from the beginning */
  stateLoaded: { ok: boolean }
  stats: { fps: number; speed: number; vps: number }
  stopped: { code: number }
  title: { title: string }
}

export class DolphinPlayer {
  constructor(iframe: HTMLIFrameElement, options?: { origin?: string })
  ready(): Promise<DolphinHello>
  on<E extends keyof DolphinEvents>(event: E, listener: (detail: DolphinEvents[E]) => void): () => void
  once<E extends keyof DolphinEvents>(event: E, listener: (detail: DolphinEvents[E]) => void): () => void
  start(options: DolphinStartOptions): Promise<'starting'>
  pause(): Promise<'paused'>
  resume(): Promise<'resumed'>
  stop(): Promise<'stopped'>
  saveState(): Promise<ArrayBuffer>
  /** Resolves once the state is loaded, and rejects if it couldn't be */
  loadState(data: ArrayBuffer): Promise<'loaded'>
  setHostInput(input: { buttons?: DolphinHostButton[]; keys?: string[] }): Promise<'set'>
  listGames(): Promise<{ games: DolphinStoredGame[]; quota: number; usage: number }>
  /** Whether there was one; rejects for the game being played */
  removeGame(name: string): Promise<boolean>
  getSaves(): Promise<{ files: DolphinSaveFile[]; gameId: string }>
  setVolume(volume: number): Promise<number>
  setSpeedLimit(on: boolean): Promise<boolean>
  screenshot(): Promise<Blob>
  dispose(): void
}
