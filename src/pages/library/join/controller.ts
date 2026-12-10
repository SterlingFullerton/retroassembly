import { platformMap } from '#@/constants/platform.ts'
import { padButtonCount } from '#@/emulator/play-together.ts'
import { type KeyInputs, type PadSource, standardButton } from '#@/input/guest-pad.ts'
import { type RetroPadButton, retroPadButtons } from '#@/input/retropad.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'

// What the join page plays with and shows, worked out apart from the page so it can be tested

// The names the gamepad settings call the shoulder buttons by
const settingNames: Partial<Record<string, string>> = { l: 'l1', r: 'r1' }

/**
 * A controller as the game hears it: where the player has set which of its buttons plays which in Settings, as they do
 * for a controller that isn't laid out the standard way, each button is moved to its standard place. As it is where
 * they haven't
 */
export function remapController(
  controller: PadSource | null | undefined,
  mapping: Readonly<Record<string, string>> | null | undefined,
): PadSource | undefined {
  if (!controller || !mapping) {
    return controller ?? undefined
  }
  const buttons = Array.from({ length: padButtonCount }, () => ({ pressed: false }))
  for (const button of retroPadButtons) {
    const setting = mapping[`input_player1_${settingNames[button] ?? button}_btn`]
    const from = setting === undefined || setting === '' ? standardButton[button] : Number(setting)
    if (Number.isInteger(from) && controller.buttons?.[from]?.pressed) {
      buttons[standardButton[button]].pressed = true
    }
  }
  return { axes: controller.axes, buttons }
}

/**
 * Whether the player has left the page: it's out of view, or another window or app has the keys. Nothing plays then,
 * the controller included, whose buttons a browser may go on reporting as they were when the player left
 */
export function isAway(page: { hasFocus: () => boolean; visibilityState: string }) {
  return page.visibilityState === 'hidden' || !page.hasFocus()
}

/**
 * Holds or lets go of the button or stick a key plays, in `held` and `stickHeld`. With the menu open the keys move in
 * it and play nothing, but one held as it opened is still let go of, so it isn't held when the menu closes. True when
 * the key played, and so is kept from the page
 */
export function holdKey(
  { down, keyName, menuOpen }: { down: boolean; keyName: string; menuOpen: boolean },
  inputs: KeyInputs,
  { held, stickHeld }: { held: Set<RetroPadButton>; stickHeld: Set<string> },
) {
  const button = inputs.buttons.get(keyName)
  const stick = inputs.sticks.has(keyName)
  if (!button && !stick) {
    return false
  }
  if (!down) {
    if (button) {
      held.delete(button)
    } else {
      stickHeld.delete(keyName)
    }
  } else if (!menuOpen) {
    if (button) {
      held.add(button)
    } else {
      stickHeld.add(keyName)
    }
  }
  return !menuOpen
}

// The settings' names for the buttons a shortcut such as pause is made of
const shortcutButtons: Record<string, string> = {
  Down: 'input_player1_down_btn',
  L1: 'input_player1_l1_btn',
  L2: 'input_player1_l2_btn',
  L3: 'input_player1_l3_btn',
  R1: 'input_player1_r1_btn',
  R2: 'input_player1_r2_btn',
  R3: 'input_player1_r3_btn',
  Select: 'input_player1_select_btn',
  Start: 'input_player1_start_btn',
}

/** Whether every button of a shortcut, such as pause's "L1 + R1", is held on a controller, by the gamepad's settings */
export function holdsShortcut(
  buttons: readonly { pressed: boolean }[],
  shortcut: string,
  mapping: Readonly<Record<string, string>>,
) {
  const parts = shortcut.split(/\s+\+\s+/u).filter(Boolean)
  return (
    parts.length > 0 &&
    parts.every((part) => {
      const index = Number(mapping[shortcutButtons[part] ?? ''])
      return Number.isInteger(index) && buttons[index]?.pressed
    })
  )
}

// Every extension a game's file can have, for a game whose console isn't known, such as one in the list of games
const anyExtension = [
  ...new Set([
    ...Object.values(platformMap).flatMap((info) => info.fileExtensions as readonly string[]),
    '.zip',
    '.7z',
  ]),
]

/**
 * A game on the server's name as the library shows it. The server names it by its title, or else its file, whose
 * extension is left off; a period in the name, as in "Dr. Kawashima", is kept
 */
export function serverGameTitle(title: string, platform?: string) {
  const own = platform ? platformMap[platform as keyof typeof platformMap]?.fileExtensions : undefined
  const extensions: readonly string[] = own ? [...own, '.zip', '.7z'] : anyExtension
  const lower = title.toLowerCase()
  const extension = extensions.find((candidate) => lower.endsWith(candidate.toLowerCase()))
  const name = extension ? title.slice(0, -extension.length) : title
  return getRomGoodcodes({ name, platform }).rom || title
}

/**
 * What a joined game's turning is kept under on this device, for a DS game, the only kind held on its side: the game
 * in the library where the invitation says which, so it's turned as it is played on this device, else its console and
 * name. Nothing for any other console's game
 */
export function getRotationKey(invitation: {
  controls: string
  platform?: string
  playRom?: string
  rom?: string
  save?: { rom?: string }
  title: string
}) {
  if (invitation.controls !== 'ds') {
    return
  }
  return (
    invitation.playRom ??
    invitation.save?.rom ??
    invitation.rom ??
    `${invitation.platform ?? 'nds'}:${invitation.title}`
  )
}
