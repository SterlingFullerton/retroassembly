import { arcadeConsoles } from './arcade.ts'
import { atariConsoles } from './atari.ts'
import { bandaiConsoles } from './bandai.ts'
import { type CoreName, emulators } from './emulators.ts'
import { necConsoles } from './nec.ts'
import { nintendoConsoles } from './nintendo.ts'
import { otherConsoles } from './other.ts'
import { segaConsoles } from './sega.ts'
import { snkConsoles } from './snk.ts'
import { sonyConsoles } from './sony.ts'
import type {
  ConsoleDefinition,
  ControllerButton,
  ControlsKind,
  EmulatorDefinition,
  HintsKind,
  KeyboardKind,
  LaunchProfile,
  ShaderCacheSetup,
} from './types.ts'

// Every console the app plays, one file per controller family. RetroPie's platform list was a starting point for the
// names and file types, though they're not identical: https://github.com/RetroPie/RetroPie-Setup/blob/master/platforms.cfg
export const consoles = {
  ...arcadeConsoles,
  ...atariConsoles,
  ...bandaiConsoles,
  ...necConsoles,
  ...nintendoConsoles,
  ...otherConsoles,
  ...segaConsoles,
  ...snkConsoles,
  ...sonyConsoles,
} satisfies Record<string, ConsoleDefinition>

export type ConsoleName = keyof typeof consoles

/** A console by its name, or undefined for one the app doesn't have */
export function getConsole(platform: string): ConsoleDefinition | undefined {
  return (consoles as Record<string, ConsoleDefinition>)[platform]
}

export interface ResolvedConsole {
  /** Select inserts a coin */
  coin: boolean
  console: ConsoleDefinition
  /** The buttons of the console's own controller, as its emulator reads them; empty if they're the RetroPad's */
  controller: ControllerButton[]
  controls: ControlsKind
  emulator: (typeof emulators)[CoreName]
  hints: HintsKind
  keyboard: KeyboardKind
  /** How many play a game together: the controllers the console takes (see ConsoleDefinition.players) */
  players: number
  /** The extension of the game's own save as the emulator writes it */
  saveFileType: string
  launch: {
    attachVirtualGamepad: boolean
    audioLatency: null | number
    canvasThumbnail: boolean
    dualShockRemap: boolean
    nudgeAfterStart: boolean
    rewindBufferSize: number
    runAhead: boolean
    shaderCache: ShaderCacheSetup | null
    stickAxes: 'both' | 'left' | null
    threads: boolean
  }
  /** Where the game's own saves are kept, when they're a folder, relative to RetroArch's saves folder */
  saveFolder: null | string
}

/** Everything about playing a game on `platform` with the emulator `core` */
export function resolveConsole(platform: string, core: string): ResolvedConsole {
  const definition: ConsoleDefinition = consoles[platform as ConsoleName]
  const emulator = emulators[core as CoreName]
  const setup = definition?.setups?.find(({ cores }) => !cores || cores.includes(core as CoreName))
  const launch: LaunchProfile = (emulator as EmulatorDefinition | undefined)?.launch ?? {}
  return {
    coin: Boolean(definition?.coin),
    console: definition,
    controller: setup?.controller ?? [],
    controls: setup?.controls ?? 'generic',
    emulator,
    hints: setup?.hints ?? 'generic',
    keyboard: setup?.keyboard ?? 'standard',
    launch: {
      attachVirtualGamepad: Boolean(launch.attachVirtualGamepad || definition?.attachVirtualGamepad),
      audioLatency: launch.audioLatency ?? null,
      canvasThumbnail: Boolean(launch.canvasThumbnail),
      dualShockRemap: Boolean(launch.dualShockRemap),
      nudgeAfterStart: Boolean(launch.nudgeAfterStart),
      rewindBufferSize: launch.heavy ? 100 : 20,
      runAhead: !launch.heavy,
      shaderCache: launch.shaderCache ?? null,
      stickAxes: launch.stickAxes ?? null,
      threads: Boolean(launch.threads),
    },
    players: definition?.players ?? 1,
    saveFileType: (emulator as EmulatorDefinition | undefined)?.saveFileType ?? 'srm',
    saveFolder: (emulator as EmulatorDefinition | undefined)?.saveFolder ?? null,
  }
}
