import type { Nostalgist } from 'nostalgist'
import type { SharedPause } from '../play-together.ts'

// What the game's page and a linked console's frame say to each other (see linked-consoles.ts and console-frame.ts)

/** The page to the frame: its script, then the game to start, its buttons, and pausing and resuming it */
export type ConsoleFrameMessage =
  /** A friend's answer to the console's offer (see console-frame:guest) */
  | { answer: string; type: 'console-frame:answer' }
  | { button: string; down: boolean; type: 'console-frame:input' }
  /** Lets go of the friend playing this console, and their connection, once the console's save has gone to them */
  | { type: 'console-frame:guest-close' }
  /** Makes a connection for a friend to play this console over: its offer comes back (see console-frame:offer) */
  | { iceServers: RTCIceServer[]; reachableAt: string; type: 'console-frame:guest' }
  /**
   * The friend's answer to the console's new offer, made as their connection was lost; none if none came, or null if
   * they've gone for good (see HostOptions.restart)
   */
  | { answer?: string | null; type: 'console-frame:restart-answer' }
  /** Whether the friend's still there, as asked (see console-frame:still-there); nothing if it can't be told */
  | { there?: boolean; type: 'console-frame:still-there-answer' }
  /** What the friend's picture is sent at most, in bits a second, or none (see HostOptions.onSending) */
  | { cap?: number; type: 'console-frame:limit-sending' }
  /** Whether the shared game is paused, for the friend playing this console */
  | { pause: SharedPause; type: 'console-frame:shared-pause' }
  | { script: string; type: 'console-frame:load' }
  | { type: 'console-frame:pause' }
  | { type: 'console-frame:resume' }
  | {
      bios: { content: Blob; fileName: string }[]
      core: { js: Blob; wasm: Blob }
      /** The emulator's name (see kinds.ts) */
      coreName: string
      /** The console's id: 1 to 3, the host's own being 0 */
      id: number
      retroarchConfig: Record<string, unknown>
      retroarchCoreConfig: Record<string, string>
      rom: { content: Blob; fileName: string }
      /**
       * The emulator built to run on a thread of its own, with its sound's script, which the console runs instead
       * where its frame is cross-origin isolated (see LinkedKind.threadedFiles)
       */
      threadedCore?: { audioWorklet?: Blob; js: Blob; wasm: Blob }
      type: 'console-frame:start'
    }

/** The frame to the page: its page is up, its script is, the game started or couldn't, and how far it's got */
export type FrameReply =
  /** The friend playing this console asked for the game to be paused or resumed */
  | { ask: 'pause' | 'resume'; type: 'console-frame:ask' }
  | { frames: number; type: 'console-frame:frames'; waitMs: number }
  /** The friend's connection reached this console, or was lost or ended */
  | { connected: boolean; type: 'console-frame:guest-state' }
  /** The friend was let go (see console-frame:guest-close) */
  | { type: 'console-frame:guest-closed' }
  | { offer: string; type: 'console-frame:offer' }
  /** A new offer for the friend, whose connection was lost, to make it again (see console-frame:restart-answer) */
  | { offer: string; type: 'console-frame:restart-offer' }
  /** What the browser estimates it can send the friend's picture at, in bits a second (see HostOptions.onSending) */
  | { target?: number; type: 'console-frame:sending' }
  /** Asks whether the friend, not heard from for a while, is still there (see HostOptions.stillThere) */
  | { type: 'console-frame:still-there' }
  | { message: string; type: 'console-frame:failed' }
  | { type: 'console-frame:loaded' }
  | { type: 'console-frame:ready' }
  | { type: 'console-frame:started' }

type ModuleOptions = NonNullable<Extract<Parameters<typeof Nostalgist.prepare>[0], object>['emscriptenModule']>

/** What the frontend gives a linked emulator's browser build, besides what Nostalgist knows of, as its Emscripten module's */
export type LinkedModuleOptions = ModuleOptions & {
  /** Where a threaded build's sound script is, as it's started from a copy of its own script */
  audioWorkletScript?: string
  /** Free-running frames, for a console after the host's (see the Nostalgist patch) */
  framePacing?: 'free'
  /** Where a threaded build's own script is, for its threads to start from */
  mainScriptUrlOrBlob?: string
  /** A packet is handed to the emulator as it arrives, not at its next frame (see kinds.ts) */
  netpacketEager?: boolean
  netpacketQueue: { data: Uint8Array; from: number }[]
  /** From a threaded build asked to (see tellFrames): a frame it drew has reached its canvas */
  onFrameShown?: () => void
  onNetpacket: (bytes: Uint8Array, to: number) => void
}

function call(module: object, name: string, ...args: number[]) {
  const exported: unknown = Reflect.get(module, name)
  return typeof exported === 'function' ? exported(...args) : undefined
}

/**
 * The link of a console's emulator, melonDS DS or Gambatte built for the browser, by what its Emscripten module exports (see
 * src/assets/cores/readme.md): starting it as console `id` (0 the host), telling the host another console
 * joined or left, and handing it a packet from another console
 */
export function getNetpacket(module: object) {
  return {
    connected: (id: number) => call(module, '_netpacket_connected', id),
    disconnected: (id: number) => call(module, '_netpacket_disconnected', id),
    /** Frames the emulator has run */
    frames: () => Number(call(module, '_netpacket_frame_count') ?? 0),
    /**
     * The queues a threaded emulator keeps its packets in, for a worker to pass them by (see relay.ts), which the
     * emulator is told to count on from here. Nothing from an emulator that has none
     */
    queues() {
      const inbox = Number(call(module, '_netpacket_inbox') ?? 0)
      const outbox = Number(call(module, '_netpacket_outbox') ?? 0)
      const memory: unknown = Reflect.get(Reflect.get(module, 'HEAPU8') ?? {}, 'buffer')
      if (!inbox || !outbox || !(memory instanceof SharedArrayBuffer)) {
        return
      }
      call(module, '_netpacket_relay', 1)
      return { inbox, memory, outbox }
    },
    receive(bytes: Uint8Array, from: number) {
      const receive: unknown = Reflect.get(module, 'netpacketReceive')
      if (typeof receive !== 'function') {
        return false
      }
      receive(bytes, from)
      return true
    },
    start: (id: number) => call(module, '_netpacket_start', id),
    /** Has a threaded emulator say when each frame it draws has reached its canvas (Module.onFrameShown), or stop */
    tellFrames: (on: boolean) => call(module, '_netpacket_tell_frames', on ? 1 : 0),
    /** Milliseconds it has spent waiting for other consoles' packets */
    waitMs: () => Number(Reflect.get(Reflect.get(module, 'netpacketStats') ?? {}, 'waitMs') ?? 0),
  }
}
