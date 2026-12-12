// The consoles whose games can be played linked, each player on a console of their own run on the host's computer (see
// linked-consoles.ts), and what differs between them: a DS's local wireless, for up to four, or the link cable between
// two Game Boys

import type { CoreName } from '#@/constants/core.ts'
import { desmumeCores, dsvFromSave, linkedSaveCore, linkedSaveType, saveFromDsv } from './ds-save.ts'

export interface LinkedKind {
  /** The emulator every console of the game runs, whatever the player's own for the console is */
  core: CoreName
  /**
   * The build of that emulator the consoles run, when it isn't the one played alone: melonDS DS's linked build, whose
   * consoles can wait inside a frame for each other's packets, which makes every frame slower (see bundled-cores.ts)
   */
  files?: string
  /**
   * The build the consoles after the host's run where the browser lets them have threads (a frame that's cross-origin
   * isolated, see console-frame.ts): RetroArch and the emulator on a thread of their own, so the consoles a page runs
   * don't share its one thread, which is where a browser that gives every frame of a site one process runs them all
   */
  threadedFiles?: string
  /** What that emulator needs to be linked, besides each console's nickname */
  coreOptions: Record<string, string>
  /**
   * Whether a console answers a packet the moment it arrives rather than at its next frame (see the bridge in
   * src/assets/cores/readme.md): a link cable's byte, which the console that sent it waits on
   */
  eager: boolean
  /** The most consoles a game has, the host's among them */
  maxConsoles: number
  /** What Play with friends says it's for, under its name */
  noteI18nKey: string
  /** Whether the server can run its linked consoles too, as it can the DS's */
  onServer: boolean
  /** How a player's save of the game is kept (see own-save.ts) */
  save: LinkedSaveKind
  /** A console's picture, in its own pixels */
  screen: { height: number; width: number }
}

/**
 * A linked game's save: the emulator and file type it's kept as, and the player's own emulators for the console that
 * keep the same save in a form of their own (`likeCores`). Their newest save with one of those is what the linked
 * console starts from when it's the newer, made plain (`fromLike`); and the console's save is kept as theirs as well,
 * made like it (`toLike`, given their last), so their next game alone continues from it
 */
export interface LinkedSaveKind {
  core: string
  fromLike: (like: Uint8Array) => Uint8Array | undefined
  likeCores: ReadonlySet<string>
  likeType: string
  toLike: (save: Uint8Array, like: Uint8Array) => Uint8Array | undefined
  type: string
}

/**
 * A Game Boy's save is the cartridge's memory, the same in every emulator. Some put the cartridge's clock after it
 * (mGBA): a linked console's save, which has none, is given the clock of the player's last one
 */
function withClockOf(save: Uint8Array, like: Uint8Array) {
  if (like.length <= save.length) {
    return save
  }
  const kept = new Uint8Array(like.length)
  kept.set(save)
  kept.set(like.subarray(save.length), save.length)
  return kept
}

const gameBoy: LinkedKind = {
  core: 'gambattelink',
  coreOptions: {},
  eager: true,
  maxConsoles: 2,
  noteI18nKey: 'gameButtons.playWithFriendsNoteGameBoy',
  onServer: false,
  save: {
    core: 'gambatte',
    fromLike: (like) => like,
    likeCores: new Set(['gearboy', 'mgba', 'tgbdual']),
    likeType: 'srm',
    toLike: withClockOf,
    type: 'srm',
  },
  screen: { height: 144, width: 160 },
}

const kinds: Partial<Record<string, LinkedKind>> = {
  gb: gameBoy,
  gbc: gameBoy,
  nds: {
    core: 'melondsds',
    // A DS's wireless address is made from its console's nickname. No dot drawn on the touch screen under the pointer,
    // which the player's own pointer already is. Both screens, one over the other with no gap, whatever the host's own
    // layout: every console is drawn in a frame of that shape (see screen below), and a friend's console is given only
    // these options (as on the server, see nas_games_handlers.go)
    coreOptions: {
      melonds_mac_address_mode: 'from-username',
      melonds_number_of_screen_layouts: '1',
      melonds_screen_gap: '0',
      melonds_screen_layout1: 'top-bottom',
      melonds_show_cursor: 'disabled',
    },
    eager: false,
    files: 'melondsds_linked',
    maxConsoles: 4,
    noteI18nKey: 'gameButtons.playWithFriendsNote',
    onServer: true,
    // melonDS DS reads and writes the plain save, kept as melonDS's; DeSmuME keeps the same save as a .dsv
    save: {
      core: linkedSaveCore,
      fromLike: saveFromDsv,
      likeCores: desmumeCores,
      likeType: 'dsv',
      toLike: dsvFromSave,
      type: linkedSaveType,
    },
    screen: { height: 384, width: 256 },
    threadedFiles: 'melondsds_linked_threads',
  },
}

/** How games of console `platform` are linked, or none when they can't be */
export function getLinkedKind(platform: string) {
  return kinds[platform]
}

/**
 * How the save of a game played alone with emulator `core` is kept, when that's a linked emulator played alone too
 * (melonDS DS): as its linked games' is, so the player's save is the same however they play
 */
export function getSoloSaveKind(core: string) {
  return getLinkedKindOfCore(core)?.save
}

/** How the console whose linked games run emulator `core` is linked */
export function getLinkedKindOfCore(core: string) {
  return Object.values(kinds).find((kind) => kind?.core === core)
}

/** How a console is named to the others, by its id: also what its wireless address is made from */
export function getConsoleNickname(id: number) {
  return `Player${id + 1}`
}

/**
 * What every console of a linked game runs with, of either kind, over the player's own settings: the host's (`id` 0),
 * and each friend's, started from the host's. None is rewound, run fast or run ahead: the others would be left behind,
 * and running ahead runs each frame twice from a snapshot, so what a console sent would be sent again. This is also why
 * the linked emulators needn't be marked heavy (see consoles/emulators.ts): heavy only turns these off
 */
export function getLinkedRetroarchConfig(id = 0) {
  return {
    input_hold_fast_forward: 'nul',
    input_hold_fast_forward_btn: 'nul',
    input_toggle_fast_forward: 'nul',
    netplay_nickname: getConsoleNickname(id),
    rewind_enable: false,
    run_ahead_enabled: false,
  }
}
