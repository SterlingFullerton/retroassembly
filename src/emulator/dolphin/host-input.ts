import type { DolphinHostButton } from './dolphin-embed.js'

// The keys and controller buttons that open the app's pause menu, as the Dolphin player's frame is told them
// (setHostInput): while the frame has the focus they never reach the page, so the player says each press instead,
// and the game doesn't get them

// The buttons a pause combination names, by the gamepad mapping's setting for each
const buttonSettings: Record<string, string> = {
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

/**
 * The controller buttons of a pause combination such as `Select + Start`, by their index in the standard layout: one
 * button alone, or the list held together. Nothing when one of them isn't mapped
 */
export function getPauseButtons(
  combination: string,
  mapping: Readonly<Record<string, unknown>>,
): DolphinHostButton | undefined {
  const indices = combination
    .split(/\s*\+\s*/u)
    .filter(Boolean)
    .map((name) => {
      const value = mapping[buttonSettings[name] ?? '']
      // An unmapped button's setting is empty
      return typeof value === 'string' && value !== '' ? Number(value) : Number.NaN
    })
  if (indices.length === 0 || indices.some((index) => !Number.isInteger(index) || index < 0)) {
    return
  }
  return indices.length === 1 ? indices[0] : indices
}

/** What the frame is told to send the page: the pause key, by its code, and the pause buttons */
export function getDolphinHostInput({ buttons, keyCode }: { buttons?: DolphinHostButton; keyCode?: string }) {
  return { buttons: buttons === undefined ? [] : [buttons], keys: keyCode ? [keyCode] : [] }
}
