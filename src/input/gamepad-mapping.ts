// A controller's mapping as Settings › Controls edits it: which of its buttons plays each of player 1's, and the
// button pairs that pause, rewind and fast-forward

export interface GamepadShortcutMapping {
  $fast_forward: string
  $pause: string
  $rewind: string
  [key: string]: unknown
}

/** Where one of the four buttons under the right thumb is */
export type FacePosition = 'bottom' | 'left' | 'right' | 'top'

/** How a controller's button is shown: by where it is under the thumb, or by its name */
export interface PadButtonName {
  face?: FacePosition
  name: string
}

// The buttons of a standard controller, in the order browsers number them. The four under the right thumb are shown by
// where they are, as their letters differ between makers
const standardButtons: PadButtonName[] = [
  { face: 'bottom', name: '0' },
  { face: 'right', name: '1' },
  { face: 'left', name: '2' },
  { face: 'top', name: '3' },
  { name: 'L1' },
  { name: 'R1' },
  { name: 'L2' },
  { name: 'R2' },
  { name: 'Select' },
  { name: 'Start' },
  { name: 'L3' },
  { name: 'R3' },
  { name: '↑' },
  { name: '↓' },
  { name: '←' },
  { name: '→' },
  { name: 'Home' },
]

/** A button as shown: named as on a standard controller, or by its number where the browser doesn't know the layout */
export function getPadButtonName(button: number | string, standard: boolean): PadButtonName {
  const known = standard && `${button}`.trim() !== '' ? standardButtons[Number(button)] : undefined
  return known ?? { name: `${button}` }
}

/** The mapping as it's saved: without what's worked out from the shortcuts each time (see useGamepadMapping) */
export function getPersistentMapping(mapping: GamepadShortcutMapping) {
  const {
    input_enable_hotkey: _inputEnableHotkey,
    input_enable_hotkey_btn: _inputEnableHotkeyButton,
    input_hold_fast_forward_btn: _inputHoldFastForwardButton,
    input_rewind_btn: _inputRewindButton,
    ...persistentMapping
  } = mapping
  return persistentMapping
}

/** The saved mapping with `button` playing `name`: whatever else was on that button loses it */
export function bindPadButton(mapping: GamepadShortcutMapping, name: string, button: number) {
  const persistentMapping: Record<string, unknown> = getPersistentMapping(mapping)
  const changed = { ...persistentMapping, [name]: `${button}` }
  for (const [other, code] of Object.entries(persistentMapping)) {
    if (other !== name && code === `${button}`) {
      changed[other] = null
    }
  }
  return changed
}

/** Which of the controller's `count` buttons the mapping gives to nothing, such as Home */
export function getUnmappedButtons(mapping: GamepadShortcutMapping, count: number) {
  const mapped = new Set(
    Object.entries(mapping)
      .filter(([name]) => /^input_player1_\w+_btn$/u.test(name))
      .map(([, code]) => code),
  )
  return Array.from({ length: count }, (_, button) => button).filter((button) => !mapped.has(`${button}`))
}

function getShortcut(shortcut: string) {
  const [key, prefix] = shortcut.split(/\s+\+\s/u).toReversed()
  return { key, prefix: prefix || '' }
}

function formatShortcut(prefix: string, key: string) {
  return prefix ? `${prefix} + ${key}` : key
}

/** What a row shows: a button's number, or for a shortcut its pair, or the half of it the row sets */
export function getMappingValue(mapping: GamepadShortcutMapping, name: string, shortcutPart?: 'key' | 'prefix') {
  if (name === '$fast_forward' && shortcutPart === 'prefix') {
    return getShortcut(mapping.$fast_forward).prefix
  }
  if ((name === '$fast_forward' || name === '$rewind') && shortcutPart === 'key') {
    return formatShortcut(getShortcut(mapping.$fast_forward).prefix, getShortcut(mapping[name]).key)
  }
  const value = mapping[name]
  return typeof value === 'string' ? value : ''
}

/** A shortcut's choices, each with the prefix held with it */
export function getShortcutOptions(
  mapping: GamepadShortcutMapping,
  { options = [], shortcutPart }: { options?: readonly string[]; shortcutPart?: 'key' | 'prefix' },
) {
  if (shortcutPart !== 'key') {
    return options
  }
  const { prefix } = getShortcut(mapping.$fast_forward)
  return options.map((option) => formatShortcut(prefix, option))
}

/** The saved mapping with a shortcut changed. Rewind and fast-forward share their prefix */
export function setShortcut(
  mapping: GamepadShortcutMapping,
  { name, shortcutPart, value }: { name: string; shortcutPart?: 'key' | 'prefix'; value: string },
) {
  const persistentMapping = getPersistentMapping(mapping)
  if (name === '$pause') {
    return { ...persistentMapping, $pause: value }
  }
  const fastForward = getShortcut(mapping.$fast_forward)
  const rewind = getShortcut(mapping.$rewind)
  if (name === '$fast_forward' && shortcutPart === 'prefix') {
    return {
      ...persistentMapping,
      $fast_forward: formatShortcut(value, fastForward.key),
      $rewind: formatShortcut(value, rewind.key),
    }
  }
  return {
    ...persistentMapping,
    [name]: formatShortcut(name === '$fast_forward' ? fastForward.prefix : rewind.prefix, getShortcut(value).key),
  }
}

/** How far each button is pressed, from 0 to 1, and each stick axis is pushed, from -1 to 1 */
export interface PadLevels {
  axes: number[]
  buttons: number[]
}

// In twentieths: fine enough to see a trigger travel, coarse enough that a resting stick's jitter redraws nothing
function inSteps(value: number) {
  return Math.round(Math.max(-1, Math.min(1, value)) * 20) / 20
}

/**
 * A controller's buttons and sticks as the test shows them. A trigger says how far it's pulled; a button that only says
 * it's pressed counts as all the way
 */
export function readPadLevels(gamepad: {
  axes: readonly number[]
  buttons: readonly { pressed: boolean; value: number }[]
}): PadLevels {
  return {
    axes: gamepad.axes.map((axis) => (Number.isFinite(axis) ? inSteps(axis) : 0)),
    buttons: gamepad.buttons.map(({ pressed, value }) => {
      const level = Number.isFinite(value) ? inSteps(Math.abs(value)) : 0
      return pressed && level === 0 ? 1 : level
    }),
  }
}

/** The places on the controller as it's drawn in Settings: player 1's buttons, by RetroArch's names for them */
export const padSlots = [
  'up',
  'down',
  'left',
  'right',
  'a',
  'b',
  'x',
  'y',
  'l1',
  'l2',
  'l3',
  'r1',
  'r2',
  'r3',
  'select',
  'start',
] as const
export type PadSlot = (typeof padSlots)[number]

/** The browser's number for the button at each place on a standard controller: A is the right one, B the bottom one */
export const standardSlotButtons: Record<PadSlot, number> = {
  a: 1,
  b: 0,
  down: 13,
  l1: 4,
  l2: 6,
  l3: 10,
  left: 14,
  r1: 5,
  r2: 7,
  r3: 11,
  right: 15,
  select: 8,
  start: 9,
  up: 12,
  x: 3,
  y: 2,
}

// The places that say what they are by where they are: the four buttons under the thumb, and the sticks
const placesKnownByPosition = new Set<PadSlot>(['a', 'b', 'x', 'y', 'l3', 'r3'])

/**
 * Whether a place on the drawn controller needs nothing written in it: it's one known by where it is, and the button
 * there is the one a standard controller has there. Given another button, it says which
 */
export function isPlainPlace(slot: PadSlot, button: number | string, standard: boolean) {
  return standard && placesKnownByPosition.has(slot) && `${button}` === `${standardSlotButtons[slot]}`
}
