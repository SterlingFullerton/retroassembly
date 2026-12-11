import {
  getPadButtonName,
  isPlainPlace,
  type PadLevels,
  type PadSlot,
  padSlots,
  standardSlotButtons,
} from '#@/input/gamepad-mapping.ts'
import { GamepadLiveButtons } from './gamepad-live-buttons.tsx'
import { GamepadPad } from './gamepad-pad.tsx'
import { GamepadSticks } from './gamepad-sticks.tsx'
import type { PadKeyState } from './pad-key.tsx'

const slotButtons = new Set(Object.values(standardSlotButtons))

/**
 * A controller that isn't player 1, to test and to tell apart: drawn as one where the browser knows its layout, each
 * button lit as it's pressed, or else its buttons and sticks by number
 */
export function GamepadTest({ gamepad, levels }: Readonly<{ gamepad: Gamepad; levels: PadLevels }>) {
  const all = gamepad.buttons.map((_, button) => button)
  if (gamepad.mapping !== 'standard') {
    return (
      <div className='flex flex-wrap items-center gap-x-6 gap-y-3'>
        <GamepadLiveButtons buttons={all} levels={levels.buttons} standard={false} />
        {levels.axes.length > 1 ? <GamepadSticks axes={levels.axes} /> : null}
      </div>
    )
  }

  const keys = Object.fromEntries(
    padSlots.map((slot) => {
      const button = standardSlotButtons[slot]
      const shown = getPadButtonName(button, true)
      const key: PadKeyState = {
        label: shown.name,
        level: levels.buttons[button] ?? 0,
        plain: isPlainPlace(slot, button, true),
        shown,
      }
      return [slot, key]
    }),
  ) as Record<PadSlot, PadKeyState>
  const { axes } = levels
  const sticks =
    axes.length >= 4
      ? { left: [axes[0], axes[1]] as [number, number], right: [axes[2], axes[3]] as [number, number] }
      : undefined

  return (
    <GamepadPad keys={keys} sticks={sticks}>
      <GamepadLiveButtons
        buttons={all.filter((button) => !slotButtons.has(button))}
        levels={levels.buttons}
        small
        standard
      />
    </GamepadPad>
  )
}
