// The types of dolphin-embed.js, the Dolphin web player's own module for the page that shows it, copied as the player's
// build ships it (a unit test checks the copy against the one in src/assets/cores/dolphin_player.zip). Its messages
// are described in the player's EMBEDDING.md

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

export interface DolphinEvents {
  error: { message: string }
  paused: Record<string, never>
  progress: { loaded: number; phase: 'download'; total: number }
  ready: { protocol: number }
  resumed: Record<string, never>
  running: { gameId: string }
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
  loadState(data: ArrayBuffer): Promise<'loading'>
  getSaves(): Promise<{ files: DolphinSaveFile[]; gameId: string }>
  setVolume(volume: number): Promise<number>
  setSpeedLimit(on: boolean): Promise<boolean>
  screenshot(): Promise<Blob>
  dispose(): void
}
