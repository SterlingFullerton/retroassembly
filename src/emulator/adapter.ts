import { delay } from 'es-toolkit'
import type { Nostalgist } from 'nostalgist'
import type { ShaderCacheSetup } from '#@/consoles/types.ts'
import { pickPlayerOne } from '#@/utils/client/gamepad.ts'
import { type SaveFiles, zipSaveFiles } from './save-folder.ts'
import type { ShaderCacheFile } from './shader-cache.ts'
import { isWholePicture, isWholeState } from './state-file.ts'

// The only module that reaches into the emulator's internals: Nostalgist's private emulator, the Emscripten file system
// and Module, and JSEvents, the emulator's own input handlers. Everything else goes through these functions

export {
  applyVolume,
  captureGameAudio,
  closeAudioContexts,
  countAudioContexts,
  getVolume,
  type Volume,
} from './audio.ts'

// Nostalgist's emulator, with the private members used here
interface InnerEmulator {
  callCommand: (command: string) => void
  clearStateFile: () => void
  on: (event: 'beforeLaunch', listener: () => void) => void
  sendCommand: (command: string) => void
  sramFilePath: string
  stateFilePath: string
  stateThumbnailFilePath: string
}

function getInner(emulator: Nostalgist) {
  return emulator.getEmulator() as unknown as InnerEmulator
}

/** Starts the game without the state RetroArch saved automatically last time, which would otherwise be loaded */
/** Whether a game has started and not ended: running, or paused */
export function isStarted(status: string | undefined): status is 'paused' | 'running' {
  return status === 'paused' || status === 'running'
}

export function skipAutoState(emulator: Nostalgist) {
  getInner(emulator).on('beforeLaunch', () => {
    try {
      emulator.getEmscriptenFS().unlink(`${getInner(emulator).stateFilePath}.auto`)
    } catch {}
  })
}

/**
 * Has the game continue from `state` when it boots, in place of the snapshot it was prepared with: written where the
 * emulator loads its automatic snapshot from, after the player has put the prepared one there
 */
export function replaceAutoState(emulator: Nostalgist, state: Uint8Array) {
  getInner(emulator).on('beforeLaunch', () => {
    const fs = emulator.getEmscriptenFS()
    const filePath = `${getInner(emulator).stateFilePath}.auto`
    fs.mkdirTree(filePath.slice(0, filePath.lastIndexOf('/')))
    fs.writeFile(filePath, state)
  })
}

/** Puts the game's own save (memory card, battery save) where the emulator looks for it, before the game boots */
export function restoreGameSave(emulator: Nostalgist, save: Uint8Array) {
  getInner(emulator).on('beforeLaunch', () => {
    const fs = emulator.getEmscriptenFS()
    const filePath = getInner(emulator).sramFilePath
    fs.mkdirTree(filePath.slice(0, filePath.lastIndexOf('/')))
    fs.writeFile(filePath, save)
  })
}

// RetroArch's own folder in the emulator's files, which an emulator's shader cache folder is given relative to
const userdataFolder = '/home/web_user/retroarch/userdata'

/** Puts a game's shader cache where the emulator looks for it, before the game boots, for them to be compiled then */
export function restoreShaderCache(emulator: Nostalgist, setup: ShaderCacheSetup, files: ShaderCacheFile[]) {
  const folder = `${userdataFolder}/${setup.folder}`
  // Only files of the cache's own kind, straight in its folder
  const own = files.filter(
    ({ path }) =>
      path.startsWith(`${folder}/`) && !path.slice(folder.length + 1).includes('/') && path.endsWith(setup.extension),
  )
  if (own.length === 0) {
    return
  }
  getInner(emulator).on('beforeLaunch', () => {
    const fs = emulator.getEmscriptenFS()
    fs.mkdirTree(folder)
    for (const { content, path } of own) {
      fs.writeFile(path, content)
    }
  })
}

/** The game's shader cache as the emulator has written it so far, if it has */
export function readShaderCache(emulator: Nostalgist, setup: ShaderCacheSetup): ShaderCacheFile[] {
  const folder = `${userdataFolder}/${setup.folder}`
  try {
    const fs = emulator.getEmscriptenFS()
    return (fs.readdir(folder) as string[])
      .filter((name) => name.endsWith(setup.extension))
      .map((name) => {
        const path = `${folder}/${name}`
        return { content: new Uint8Array(fs.readFile(path) as Uint8Array), path }
      })
  } catch {
    return []
  }
}

/**
 * Whether the emulator is paused part-way through a frame, waiting to resume (the N64's can be): a command run then would
 * send it into a loop forever, so Nostalgist's commands wait (see its patch), and what needs one straight away gives up
 */
export function isMidFrame(emulator: Nostalgist) {
  const { Asyncify } = emulator.getEmscripten() as { Asyncify?: { currData?: unknown } | null }
  return Boolean(Asyncify?.currData)
}

// The emulator's own function that pauses or resumes the game, as Nostalgist's PAUSE_TOGGLE runs it
const togglePauseFunction = '_cmd_toggle_pause'

/**
 * The N64 emulator's nudge just after it starts: paused and resumed at once, so it carries on running. A game continued
 * from a snapshot starts part-way through a frame and stays there until this frees it, so these go straight through,
 * not held back until the frame finishes as other commands are (they would wait for ever, and be dropped)
 */
export async function nudge(emulator: Nostalgist) {
  const { Module } = emulator.getEmscripten() as { Module: Record<string, (() => void) | undefined> }
  const togglePause = Module[togglePauseFunction]
  await delay(0)
  togglePause?.()
  await delay(0)
  togglePause?.()
}

/**
 * Reads the game's own save as it is now. RetroArch writes it out when told, straight away, so this needs no frames to
 * run and works while the game is paused or the page is being hidden. Nothing is returned when the game has nothing
 * saved yet (some emulators write no file until the game saves)
 */
export function readGameSave(emulator: Nostalgist) {
  const fs = emulator.getEmscriptenFS()
  const inner = getInner(emulator)
  try {
    // Mid-frame the command waits for the frame to finish, and the save is read as it was last written
    inner.callCommand('_cmd_savefiles')
    return new Uint8Array(fs.readFile(inner.sramFilePath) as Uint8Array)
  } catch {}
}

// RetroArch's own function that writes the game's save out, as Nostalgist's command runs it
const saveFilesFunction = '_cmd_savefiles'

/**
 * Reads the game's own save as the game has it now, for melonDS DS linked to other consoles. It spends most of each
 * frame waiting for their packets, part-way through the frame, where readGameSave()'s command would wait for the frame
 * to finish and rarely run. The command is run there all the same: unlike the N64's pause, a wait for packets carries
 * on by itself, and writing the save out runs none of the emulator
 */
export function readLinkedGameSave(emulator: Nostalgist) {
  const fs = emulator.getEmscriptenFS()
  const inner = getInner(emulator)
  const { Module } = emulator.getEmscripten() as { Module: Record<string, (() => void) | undefined> }
  try {
    Module[saveFilesFunction]?.()
    return new Uint8Array(fs.readFile(inner.sramFilePath) as Uint8Array)
  } catch {}
}

// Where RetroArch keeps saves and system files, in the emulator's file system
const savesDirectory = '/home/web_user/retroarch/userdata/saves'
const systemDirectory = '/home/web_user/retroarch/userdata/system'

type EmscriptenFS = ReturnType<Nostalgist['getEmscriptenFS']>

// A file in a save folder: where it is, under the folder and in the emulator's file system, and what says it changed
interface SaveFileEntry {
  changed: string
  full: string
  path: string
}

function listFiles(fs: EmscriptenFS, directory: string, prefix = ''): SaveFileEntry[] {
  let names: string[]
  try {
    names = fs.readdir(directory) as string[]
  } catch {
    return []
  }
  return names
    .filter((name) => name !== '.' && name !== '..')
    .flatMap((name) => {
      const full = `${directory}/${name}`
      const { mode, mtime, size } = fs.stat(full)
      return fs.isDir(mode)
        ? listFiles(fs, full, `${prefix}${name}/`)
        : [{ changed: `${size} ${new Date(mtime).getTime()}`, full, path: `${prefix}${name}` }]
    })
}

function writeFiles(fs: EmscriptenFS, directory: string, files: SaveFiles) {
  for (const [path, content] of files) {
    const filePath = `${directory}/${path}`
    fs.mkdirTree(filePath.slice(0, filePath.lastIndexOf('/')))
    fs.writeFile(filePath, content)
  }
}

/**
 * Reads the game's own saves, for an emulator that keeps them as a folder of files (the PSP's), as one zip. The
 * emulator writes them when the game saves, so this, too, works while the game is paused or the page is being hidden.
 * Nothing is returned when the game has saved nothing yet
 */
export function readGameSaveFolder(emulator: Nostalgist, folder: string) {
  const fs = emulator.getEmscriptenFS()
  const entries = listFiles(fs, `${savesDirectory}/${folder}`)
  if (entries.length === 0) {
    return
  }
  // Read every 30 seconds while the game runs, and the saves rarely change: the files are only read, zipped and
  // checksummed again when one's size or time has, which would otherwise hold up the game's frames each time
  const signature = entries.map(({ changed, path }) => `${path} ${changed}`).join('\n')
  const last = lastSaveFolders.get(emulator)
  if (last?.signature === signature) {
    return last.zip
  }
  const zip = zipSaveFiles(entries.map(({ full, path }) => [path, new Uint8Array(fs.readFile(full) as Uint8Array)]))
  lastSaveFolders.set(emulator, { signature, zip })
  return zip
}

// Each game's save folder as last read: its files' sizes and times, and the zip they made
const lastSaveFolders = new WeakMap<Nostalgist, { signature: string; zip: ReturnType<typeof zipSaveFiles> }>()

/** Puts the game's own saves back in their folder before the game boots */
export function restoreGameSaveFolder(emulator: Nostalgist, folder: string, files: SaveFiles) {
  getInner(emulator).on('beforeLaunch', () => {
    writeFiles(emulator.getEmscriptenFS(), `${savesDirectory}/${folder}`, files)
  })
}

/** Puts files an emulator needs besides the game (PPSSPP's fonts and dialog graphics) in RetroArch's system folder */
export function installSystemFiles(emulator: Nostalgist, files: SaveFiles) {
  getInner(emulator).on('beforeLaunch', () => {
    writeFiles(emulator.getEmscriptenFS(), systemDirectory, files)
  })
}

// PCSX ReARMed's DualShock: libretro's analog controller (5), the second of its kinds, as RetroArch numbers it.
// RetroArch only takes a controller type for a core from its remap file, which is written before each launch
const dualShock = 517

const contentDirectory = '/home/web_user/retroarch/userdata/content'

// The parts of Emscripten's file system used to put a game in place that's read from storage as it plays
interface FileNode {
  stream_ops: Record<string, (...args: never[]) => unknown>
}
interface GameFileSystem {
  // eslint-disable-next-line max-params -- Emscripten's own signature
  createFile: (parent: string, name: string, properties: object, canRead: boolean, canWrite: boolean) => FileNode
  readdir: (path: string) => string[]
  unlink: (path: string) => void
  writeFile: (path: string, data: Uint8Array, options?: { canOwn?: boolean }) => void
}

/**
 * Puts the game in the emulator's content folder, in place of the placeholder it was prepared with: either its bytes,
 * or a file whose every read comes from `reader`, so the game itself never has to be in memory
 */
export function installGame(
  emulator: Nostalgist,
  game:
    | { bytes: Uint8Array }
    | {
        reader: {
          // eslint-disable-next-line max-params -- as Emscripten reads a file
          read: (target: Int8Array, offset: number, position: number, length: number) => number
          size: number
        }
      },
) {
  getInner(emulator).on('beforeLaunch', () => {
    const fs = emulator.getEmscriptenFS() as unknown as GameFileSystem
    const name = fs.readdir(contentDirectory).find((entry) => entry !== '.' && entry !== '..') ?? ''

    const path = `${contentDirectory}/${name}`
    fs.unlink(path)
    if ('bytes' in game) {
      fs.writeFile(path, game.bytes, { canOwn: true })
      return
    }
    const { reader } = game
    const node = fs.createFile(contentDirectory, name, {}, true, false)
    // Its size, for the emulator to see, while the bytes stay in storage
    Object.defineProperty(node, 'usedBytes', { get: () => reader.size })
    node.stream_ops = {
      ...node.stream_ops,
      // eslint-disable-next-line max-params -- Emscripten's own signature
      read: (_stream: unknown, buffer: Int8Array, offset: number, length: number, position: number) =>
        position >= reader.size ? 0 : reader.read(buffer, offset, position, Math.min(length, reader.size - position)),
    }
  })
}

/** Tells the PlayStation's emulator its controller is a DualShock, with a remap file written before it launches */
export function setDualShockController(emulator: Nostalgist, remapDirectory: string) {
  getInner(emulator).on('beforeLaunch', () => {
    const fs = emulator.getEmscriptenFS()
    const directory = `${remapDirectory}/PCSX-ReARMed`
    fs.mkdirTree(directory)
    fs.writeFile(`${directory}/PCSX-ReARMed.rmp`, `input_libretro_device_p1 = "${dualShock}"\n`)
  })
}

/**
 * Makes the game's pause and resume say which they want, rather than flip it. Nostalgist pauses by sending RetroArch
 * "toggle pause" and noting it did; one toggle lost, such as a pause sent while the N64 emulator waits for its nudge as
 * it starts (see nudge), and every one after lands the wrong way: the game then runs only while the menu that should
 * pause it is open. The emulators built for this fork can be told pause or unpause outright. Mid-frame that waits
 * until the frame is done (see isMidFrame), and then does whichever was asked last. Other emulators toggle as before
 */
export function pauseOutright(emulator: Nostalgist) {
  const { Module } = emulator.getEmscripten() as { Module: Record<string, (() => void) | undefined> }
  const { _cmd_pause: pauseNow, _cmd_unpause: unpauseNow } = Module
  if (!pauseNow || !unpauseNow) {
    return
  }
  const inner = getInner(emulator) as unknown as { gameStatus: string; pause: () => void; resume: () => void }
  let wanted: 'paused' | 'running' | undefined
  let waiting = false
  function apply() {
    waiting = false
    // A game that's been exited has nothing left to pause, and asking its emulator anything throws
    if (!wanted || inner.gameStatus === 'initial' || inner.gameStatus === 'terminated') {
      return
    }
    let midFrame: boolean
    try {
      midFrame = isMidFrame(emulator)
    } catch {
      return
    }
    if (midFrame) {
      waiting = true
      setTimeout(apply, 0)
      return
    }
    try {
      if (wanted === 'paused') {
        pauseNow?.()
      } else {
        unpauseNow?.()
      }
    } catch {}
  }
  function ask(status: 'paused' | 'running') {
    // Exited, it stays so: a late pause or resume doesn't bring its status back
    if (inner.gameStatus === 'terminated') {
      return
    }
    wanted = status
    inner.gameStatus = status
    if (!waiting) {
      apply()
    }
  }
  inner.pause = () => ask('paused')
  inner.resume = () => ask('running')
  // A pause or resume asked for before this, which may have been lost, is made so
  if (isStarted(inner.gameStatus)) {
    ask(inner.gameStatus)
  }
}

/**
 * Leaves fullscreen to the page. RetroArch, in the emulators built for this fork (N64, PSP, DS), follows the page into
 * and out of fullscreen with a fullscreen of its own, which starts its video afresh: the N64's renderer doesn't survive
 * that, and the game is left black with no frames. RetroArch skips it when told to by its environment, read as it starts
 */
export function ignorePageFullscreen(emulator: Nostalgist) {
  const { ENV } = emulator.getEmscripten() as { ENV?: Record<string, string> }
  if (ENV) {
    ENV.DISABLE_DETECT_ENTER_FULLSCREEN = '1'
  }
}

/** Starts the emulator with the camera blocked, which some cores would otherwise ask for, and unblocks it after */
export async function startWithoutCamera(emulator: Nostalgist) {
  const mediaDevices = globalThis.navigator?.mediaDevices
  const getUserMedia = mediaDevices?.getUserMedia
  try {
    // @ts-expect-error blocking the camera request by removing the function the core would call
    mediaDevices.getUserMedia = null
  } catch {}
  try {
    await emulator.start()
  } finally {
    try {
      if (mediaDevices) {
        mediaDevices.getUserMedia = getUserMedia
      }
    } catch {}
  }
}

// A snapshot is two files: the state, and the picture of the screen RetroArch takes with it
function snapshotFiles(emulator: Nostalgist) {
  const inner = getInner(emulator)
  const fs = emulator.getEmscriptenFS()
  function read(filePath: string) {
    try {
      return fs.readFile(filePath) as Uint8Array<ArrayBuffer>
    } catch {}
  }
  let lastSizes = ''
  return {
    /** Both files once they're whole; for a state of another format, once neither has grown since last asked */
    take() {
      const [state, thumbnail] = [read(inner.stateFilePath), read(inner.stateThumbnailFilePath)]
      const sizes = `${state?.length},${thumbnail?.length}`
      const unchanged = sizes === lastSizes
      lastSizes = sizes
      if (!state?.length || !thumbnail || !isWholePicture(thumbnail) || !(isWholeState(state) ?? unchanged)) {
        return
      }
      inner.clearStateFile()
      return {
        state: new Blob([state], { type: 'application/octet-stream' }),
        thumbnail: new Blob([thumbnail], { type: 'image/png' }),
      }
    },
  }
}

/**
 * Takes a snapshot of the game: the state and a picture of the screen, once RetroArch has written both all the way.
 * Nostalgist's own `saveState` takes the file as soon as it stops growing for a moment, which, with frames held up,
 * can be part-way through; such a snapshot is kept without complaint and turned down when it's loaded
 */
export async function takeState(emulator: Nostalgist, timeoutMs = 10_000) {
  const inner = getInner(emulator)
  inner.clearStateFile()
  inner.sendCommand('SAVE_STATE')
  const files = snapshotFiles(emulator)
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    await delay(50)
    const taken = files.take()
    if (taken) {
      return taken
    }
  }
  throw new Error('The snapshot took too long')
}

/**
 * Saves the game straight away, for a page being hidden. Browsers stop the animation frames that drive the emulator as
 * soon as a page is hidden, so a normal save would only finish once the page is shown again, if it still exists by
 * then. Cores built for this fork (DS) let the page run the main loop itself, so the save can finish right away.
 * Returns nothing for other cores.
 */
export function saveStateImmediately(emulator: Nostalgist): undefined | { state: Blob; thumbnail: Blob } {
  const { Module } = emulator.getEmscripten() as { Module: { runMainLoopIterations?: (count: number) => boolean } }
  const { runMainLoopIterations } = Module
  // Mid-frame it can't be saved straight away (see isMidFrame); the caller saves the usual way instead
  if (!runMainLoopIterations || isMidFrame(emulator)) {
    return
  }
  const inner = getInner(emulator)
  inner.clearStateFile()
  inner.sendCommand('SAVE_STATE')
  const files = snapshotFiles(emulator)
  const deadline = performance.now() + 2000
  while (performance.now() < deadline) {
    if (!runMainLoopIterations(1)) {
      return
    }
    const taken = files.take()
    if (taken) {
      return taken
    }
  }
}

/**
 * Sends a key to RetroArch the way the emulator's own buttons do: straight to its keyboard handlers, as if from the
 * game's canvas. A real key press in a text field isn't seen by RetroArch, which ignores text fields
 */
export function sendKey(emulator: Nostalgist, type: 'keydown' | 'keyup', code: string) {
  const { JSEvents } = emulator.getEmscripten() as {
    JSEvents: { eventHandlers: { eventListenerFunc: (event: unknown) => void; eventTypeString: string }[] }
  }
  const target = emulator.getCanvas()
  for (const { eventListenerFunc, eventTypeString } of JSEvents.eventHandlers) {
    if (eventTypeString === type) {
      try {
        eventListenerFunc({ code, target })
      } catch {}
    }
  }
}

/** A gamepad the emulator reads alongside real ones, as the browser's Gamepad API describes one */
export interface EmulatorGamepad {
  axes: number[]
  buttons: { pressed: boolean; touched: boolean; value: number }[]
  connected: boolean
  id: string
  index: number
  mapping: string
  timestamp: number
}

interface AttachedGamepad {
  gamepad: EmulatorGamepad
  /** Stands aside for a real controller in its place: the on-screen controls, hidden once one is used */
  yields: boolean
}

// The gamepads each emulator reads besides the real ones, by the place each takes among them
const attachedGamepads = new WeakMap<object, Map<number, AttachedGamepad>>()

// Each emulator's on-screen controls, kept apart too: a guest given the first place while the host plays from another
// seat takes their place there, and they're put back when the guest leaves it. Played from another seat, they're the
// host's still
const onScreenGamepads = new WeakMap<object, EmulatorGamepad>()

/**
 * The keys the host holds while they play from a seat other than the first, as a standard gamepad's buttons and sticks
 * (see HostSeatKeys): the emulator only reads its own keys for the first player
 */
export const hostKeys = { axes: [0, 0, 0, 0], buttons: new Set<number>() }

// Each emulator's host seat, the place among its gamepads the host plays from, when it isn't the first
const hostSeats = new WeakMap<object, { pad: EmulatorGamepad; place: number }>()

// The host's controller at their seat: the keys they hold, the controller they play with, and the on-screen controls,
// as one gamepad, as a guest's is
function hostPadFrom(pad: EmulatorGamepad, sources: unknown[]) {
  for (let index = 0; index < pad.buttons.length; index += 1) {
    const pressed =
      hostKeys.buttons.has(index) ||
      sources.some((source) => Boolean((source as Gamepad | undefined)?.buttons?.[index]?.pressed))
    pad.buttons[index] = { pressed, touched: pressed, value: pressed ? 1 : 0 }
  }
  for (let index = 0; index < pad.axes.length; index += 1) {
    const pushed = sources
      .map((source) => (source as Gamepad | undefined)?.axes?.[index] ?? 0)
      .find((value) => Math.abs(value) > 0.1)
    pad.axes[index] = hostKeys.axes[index] || pushed || 0
  }
  pad.timestamp = performance.now()
}

/**
 * The real controllers as the emulator takes them, by player: the browser's list, with the one player 1 plays with (see
 * getActiveGamepad) swapped with the one in the first place when the browser lists it elsewhere. Only with one: the
 * emulator reads a place once it's told a controller connected there, and it was told of each where the browser put it
 */
export function byPlayer(gamepads: readonly (Gamepad | null)[] | null | undefined) {
  const list: (Gamepad | null)[] = gamepads ? [...gamepads] : []
  const first = pickPlayerOne(list)
  const at = first ? list.indexOf(first) : -1
  if (at > 0 && list[0]?.connected) {
    list[at] = list[0] ?? null
    list[0] = first ?? null
  }
  return list
}

/** The real controllers by player, as the emulator takes them (see byPlayer) */
function realByPlayer() {
  try {
    return byPlayer(globalThis.navigator?.getGamepads?.())
  } catch {
    return []
  }
}

/** The gamepads attached to `emulator`, which from the first one on are added to the ones it reads each frame */
function getAttachedGamepads(emulator: Nostalgist) {
  const { JSEvents } = emulator.getEmscripten() as { JSEvents?: Record<string, unknown> }
  if (!JSEvents) {
    return
  }
  const known = attachedGamepads.get(JSEvents)
  if (known) {
    return known
  }
  const attached = new Map<number, AttachedGamepad>()
  attachedGamepads.set(JSEvents, attached)
  function withAttached(gamepads: (Gamepad | null)[] | null | undefined) {
    const list: unknown[] = byPlayer(gamepads)
    const seat = hostSeats.get(JSEvents as object)
    // The host's own controller and on-screen controls, which play from their seat when it isn't the first
    const hostSources = seat ? [list[0], onScreenGamepads.get(JSEvents as object)] : []
    if (seat) {
      list[0] = null
    }
    for (const [place, { gamepad, yields }] of attached) {
      if (seat && place === 0 && yields) {
        continue
      }
      // A real controller in the on-screen controls' place is the one being played with
      if (!(yields && list[place])) {
        gamepad.timestamp = performance.now()
        list[place] = gamepad
      }
    }
    if (seat) {
      hostPadFrom(seat.pad, hostSources)
      list[seat.place] = seat.pad
    }
    return list
  }
  // Each frame the emulator stores what navigator.getGamepads() returns here, then reads its gamepads from it
  let gamepads: unknown
  Object.defineProperty(JSEvents, 'lastGamepadState', {
    configurable: true,
    get: () => gamepads,
    set: (value) => {
      gamepads = withAttached(value)
    },
  })
  return attached
}

/**
 * Has `emulator` read the real controllers by player (see byPlayer), so the one chosen as player 1 plays as player 1
 * on any console, not only those given on-screen controls or played together, which read through here already
 */
export function readGamepadsByPlayer(emulator: Nostalgist) {
  getAttachedGamepads(emulator)
}

// The emulator only starts reading a gamepad once it's told one is connected, and stops when told it's gone. A real
// GamepadEvent can't carry an object that isn't a real gamepad, so a plain event with the same shape is sent; the
// emulator only reads its gamepad
function announceGamepad(type: 'gamepadconnected' | 'gamepaddisconnected', gamepad: EmulatorGamepad) {
  const event = new Event(type)
  Object.defineProperty(event, 'gamepad', { value: gamepad })
  globalThis.dispatchEvent(event)
}

/**
 * Lets the emulator read `gamepad` as its first controller, unless a real controller is there. It's added to the
 * gamepads the emulator reads each frame, not to navigator.getGamepads(), so the rest of the page doesn't take it for a
 * real controller
 */
export function attachGamepad(emulator: Nostalgist, gamepad: EmulatorGamepad) {
  const attached = getAttachedGamepads(emulator)
  if (!attached) {
    return
  }
  gamepad.index = 0
  attached.set(0, { gamepad, yields: true })
  onScreenGamepads.set(emulator.getEmscripten().JSEvents as object, gamepad)
  announceGamepad('gamepadconnected', gamepad)
}

// The emulator reads four controllers: the first is the player at this device, the rest can be someone else's
const lastPlace = 3

/**
 * Lets the emulator read `gamepad` as another player's controller: the second, third or fourth, in the first of those
 * places no controller has, up to `last` (the console's own controllers, less one). The first is left to whoever plays
 * at this device, keyboard or controller. Returns a function that takes it away again, or nothing when every place is
 * taken
 */
export function attachPlayerGamepad(
  emulator: Nostalgist,
  gamepad: EmulatorGamepad,
  { closed, last = lastPlace, wanted }: { closed?: ReadonlySet<number>; last?: number; wanted?: number } = {},
) {
  const attached = getAttachedGamepads(emulator)
  if (!attached) {
    return
  }
  const real = realByPlayer()
  const final = Math.min(last, lastPlace)
  const taken = attached
  const seat = hostSeats.get(emulator.getEmscripten().JSEvents as object)
  function free(place: number) {
    // A seat the host closed is given to no one
    if (closed?.has(place)) {
      return false
    }
    // The first place is the host's, unless they play from another seat; then a guest may have it
    if (place === 0) {
      return Boolean(seat) && !(taken.get(0) && !taken.get(0)?.yields)
    }
    return place <= final && place !== seat?.place && !taken.has(place) && !real[place]
  }
  // The place asked for, when the host moves a guest there, or else the first free one: the first player's only once the
  // host plays from another seat
  let place = wanted ?? 0
  if (wanted === undefined) {
    while (place <= final && !free(place)) {
      place += 1
    }
  }
  if (!free(place)) {
    return
  }
  gamepad.index = place
  attached.set(place, { gamepad, yields: false })
  announceGamepad('gamepadconnected', gamepad)
  return () => {
    if (attached.get(place)?.gamepad !== gamepad) {
      return
    }
    announceGamepad('gamepaddisconnected', gamepad)
    // The first place given back to the on-screen controls it was the host's with
    const onScreen = place === 0 ? onScreenGamepads.get(emulator.getEmscripten().JSEvents as object) : undefined
    if (onScreen) {
      attached.set(0, { gamepad: onScreen, yields: true })
    } else {
      attached.delete(place)
    }
  }
}

/**
 * Has the host play from `place` among the emulator's gamepads (counting from 0, the first player's), or from the first
 * again with 0: their controller, on-screen controls and keys (see hostKeys) are then read there, at once, with no
 * restart. False when that place has a guest or a controller of its own
 */
export function setHostSeat(emulator: Nostalgist, place: number) {
  const { JSEvents } = emulator.getEmscripten() as { JSEvents?: object }
  const attached = getAttachedGamepads(emulator)
  if (!JSEvents || !attached) {
    return false
  }
  const before = hostSeats.get(JSEvents)
  if (place === 0) {
    if (before) {
      hostSeats.delete(JSEvents)
      announceGamepad('gamepaddisconnected', before.pad)
    }
    return true
  }
  const real = realByPlayer()
  if (place > lastPlace || attached.has(place) || real[place]) {
    return false
  }
  const pad: EmulatorGamepad = before?.pad ?? {
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    connected: true,
    id: 'RetroAssembly host',
    index: place,
    mapping: 'standard',
    timestamp: 0,
  }
  // The emulator told the seat they leave is empty, before the controller is given its new one
  if (before && before.place !== place) {
    announceGamepad('gamepaddisconnected', before.pad)
  }
  pad.index = place
  hostSeats.set(JSEvents, { pad, place })
  announceGamepad('gamepadconnected', pad)
  return true
}

/**
 * Moves a few shaders' files to where their presets look for them, and mends a preset the emulator can't start with,
 * before the emulator launches
 */
export function relocateShaderFiles(nostalgist: Nostalgist, path: { join: (...parts: string[]) => string }) {
  const FS = nostalgist.getEmscriptenFS()
  const options = nostalgist.getOptions()
  const shadersDirectory = '/home/web_user/retroarch/bundle/shaders/shaders_glsl/shaders'
  switch (options.shader) {
    case 'crt/crt-easymode-halation':
      FS.mkdirTree(path.join(shadersDirectory, 'crt-easymode-halation'))
      for (const name of ['linearize', 'blur_horiz', 'blur_vert', 'threshold', 'crt-easymode-halation']) {
        FS.rename(
          path.join(shadersDirectory, `${name}.glsl`),
          path.join(shadersDirectory, 'crt-easymode-halation', `${name}.glsl`),
        )
      }

      break

    case 'crt/crt-interlaced-halation':
      FS.mkdirTree(path.join(shadersDirectory, 'crt-interlaced-halation'))
      for (const n of [0, 1, 2]) {
        FS.rename(
          path.join(shadersDirectory, `crt-interlaced-halation-pass${n}.glsl`),
          path.join(shadersDirectory, 'crt-interlaced-halation', `crt-interlaced-halation-pass${n}.glsl`),
        )
      }
      FS.mkdirTree('/home/web_user/retroarch/bundle/shaders/interpolation/shaders')
      FS.rename(
        path.join(shadersDirectory, 'quilez.glsl'),
        path.join('/home/web_user/retroarch/bundle/shaders/interpolation/shaders/quilez.glsl'),
      )

      break

    // Its one pass is drawn at the size of the screen, which is still nothing when the game starts, so the game stays
    // black. A last pass with no size of its own is drawn straight to the screen, at its size: the same picture
    case 'xbrz/xbrz-freescale': {
      const preset = path.join('/home/web_user/retroarch/bundle/shaders/shaders_glsl', 'xbrz-freescale.glslp')
      const text = new TextDecoder().decode(FS.readFile(preset))
      FS.writeFile(preset, text.replaceAll(/^\s*scale(?:_type)?0\s*=.*$/gmu, ''))
      break
    }
  }
}

/**
 * Puts another disc of a game on several discs in the drive. Discs are numbered by their place in the disc list, from 1.
 * Nostalgist only learns which disc is in once it has swapped one, so it's told the disc in the drive first
 */
export async function switchDisc(emulator: Nostalgist, from: number, to: number) {
  const { options } = emulator.getEmulator() as unknown as { options: { multiDiscIndex?: number } }
  options.multiDiscIndex ??= from
  await emulator.switchDisc(to)
}

// Whether RetroArch said it couldn't open the game it was started with, by emulator. It carries on all the same, showing
// its own menu where the game would be
const contentLoads = new WeakMap<Nostalgist, { failed: boolean; listener?: () => void }>()

/**
 * Listens to what RetroArch logs as a game is started, for it saying the game's file couldn't be opened: a file cut
 * short, of the wrong kind, or one the emulator doesn't take. `onLog` is given to Nostalgist as the emulator is got
 * ready, and `attach` names the emulator once there is one
 */
export function watchContentLoad() {
  const load: { failed: boolean; listener?: () => void } = { failed: false }
  return {
    attach(emulator: Nostalgist) {
      contentLoads.set(emulator, load)
    },
    onLog({ message }: { message: string }) {
      if (!load.failed && message.includes('Failed to load content')) {
        load.failed = true
        load.listener?.()
      }
    },
  }
}

/** Whether the emulator has said it couldn't open its game */
export function failedToOpenGame(emulator: Nostalgist) {
  return contentLoads.get(emulator)?.failed ?? false
}

/** Calls `listener` if the emulator says later that it couldn't open its game */
export function onFailedToOpenGame(emulator: Nostalgist, listener: () => void) {
  const load = contentLoads.get(emulator)
  if (load) {
    load.listener = listener
  }
}
