import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  bindPadButton,
  getMappingValue,
  getPadButtonName,
  getPersistentMapping,
  getUnmappedButtons,
  isPlainPlace,
  type PadLevels,
  type PadSlot,
  padSlots,
  setShortcut,
} from '#@/input/gamepad-mapping.ts'
import { useGamepadMapping } from '#@/pages/library/hooks/use-gamepad-mapping.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { UpdateButton } from '../update-button.tsx'
import { BindingPrompt } from './binding-prompt.tsx'
import { GamepadInput, type GamepadShortcut } from './gamepad-input.tsx'
import { GamepadLiveButtons } from './gamepad-live-buttons.tsx'
import { GamepadPad } from './gamepad-pad.tsx'
import { GamepadSticks } from './gamepad-sticks.tsx'
import type { PadKeyState } from './pad-key.tsx'
import { useBindingListener } from './use-binding-listener.ts'

const subtitle = 'mb-1.5 text-xs font-semibold tracking-wider text-(--gray-11) uppercase'

// The places whose names are the same in every language
const plainLabels: Partial<Record<PadSlot, string>> = {
  l1: 'L1',
  l2: 'L2',
  l3: 'L3',
  r1: 'R1',
  r2: 'R2',
  r3: 'R3',
  select: 'Select',
  start: 'Start',
}
const translatedLabels: Partial<Record<PadSlot, string>> = {
  a: 'input.buttonA',
  b: 'input.buttonB',
  down: 'input.down',
  left: 'input.left',
  right: 'input.right',
  up: 'input.up',
  x: 'input.buttonX',
  y: 'input.buttonY',
}

function settingOf(slot: PadSlot) {
  return `input_player1_${slot}_btn`
}

/**
 * Player 1's controller, drawn as one: each place is pressed, then given the controller's button that plays it, and
 * lights while that button is held, filled by how far it's pressed, so the drawing is also the test that every button
 * reaches the app
 */
export function GamepadMapping({
  gamepad,
  levels,
  locked = false,
}: Readonly<{
  gamepad: Gamepad
  levels: PadLevels
  /** Being tested: its places light, and none is changed */
  locked?: boolean
}>) {
  const { t } = useTranslation()
  const { isLoading, update } = usePreference()
  const mapping = useGamepadMapping()
  const [listening, setListening] = useState<PadSlot>()
  const actions = useRef<HTMLSpanElement>(null)
  const standard = gamepad.mapping === 'standard'

  function labelOf(slot: PadSlot) {
    return plainLabels[slot] ?? t(translatedLabels[slot] ?? '')
  }

  async function save(changed: Record<string, unknown>) {
    setListening(undefined)
    await update({ input: { gamepadMappings: { [gamepad.id]: changed } } })
  }

  async function bind(button: number) {
    if (listening && !isLoading) {
      await save(bindPadButton(mapping, settingOf(listening), button))
    }
  }

  async function clear() {
    if (listening && !isLoading) {
      await save({ ...getPersistentMapping(mapping), [settingOf(listening)]: null })
    }
  }

  async function choose(shortcut: GamepadShortcut, value: string) {
    if (!isLoading) {
      await save(setShortcut(mapping, { ...shortcut, value: value === 'none' ? '' : value }))
    }
  }

  useBindingListener({
    actions,
    listening: Boolean(listening),
    onButton: bind,
    onStop: () => setListening(undefined),
  })

  const keys = Object.fromEntries(
    padSlots.map((slot) => {
      const value = getMappingValue(mapping, settingOf(slot))
      const key: PadKeyState = {
        label: labelOf(slot),
        level: value === '' ? 0 : (levels.buttons[Number(value)] ?? 0),
        listening: listening === slot,
        onPick: () => {
          if (!locked) {
            setListening(listening === slot ? undefined : slot)
          }
        },
        plain: isPlainPlace(slot, value, standard),
        shown: getPadButtonName(value, standard),
      }
      return [slot, key]
    }),
  ) as Record<PadSlot, PadKeyState>

  const shortcuts: GamepadShortcut[] = [
    {
      iconClass: 'icon-[mdi--pause]',
      label: t('emulator.pause'),
      name: '$pause',
      options: ['L1 + R1', 'L2 + R2', 'L3 + R3', 'Select + Start', 'Down + Select', 'Down + Start'],
    },
    {
      iconClass: 'icon-[mdi--rewind]',
      label: t('emulator.rewind'),
      name: '$rewind',
      options: ['L1', 'L2'],
      shortcutPart: 'key',
    },
    {
      iconClass: 'icon-[mdi--thunder]',
      label: t('emulator.prefix'),
      name: '$fast_forward',
      options: ['', 'Select'],
      shortcutPart: 'prefix',
    },
    {
      iconClass: 'icon-[mdi--fast-forward]',
      label: t('emulator.fastForward'),
      name: '$fast_forward',
      options: ['R1', 'R2'],
      shortcutPart: 'key',
    },
  ]

  const unmapped = getUnmappedButtons(mapping, gamepad.buttons.length)
  const { axes } = levels
  // Told apart only on a controller the browser knows; on any other they're listed under the drawing
  const sticks =
    standard && axes.length >= 4
      ? { left: [axes[0], axes[1]] as [number, number], right: [axes[2], axes[3]] as [number, number] }
      : undefined

  return (
    <div className='flex flex-col gap-4'>
      <div data-sn-section=''>
        <GamepadPad keys={keys} sticks={sticks}>
          <GamepadLiveButtons buttons={unmapped} levels={levels.buttons} small standard={standard} />
        </GamepadPad>
        {listening ? (
          <BindingPrompt
            actions={actions}
            disabled={isLoading}
            message={t('settings.pressButtonFor', { button: labelOf(listening) })}
            onCancel={() => setListening(undefined)}
            onClear={clear}
          />
        ) : null}
      </div>

      {sticks || axes.length < 2 ? null : (
        <div>
          <div className={subtitle}>{t('gamepad.sticks')}</div>
          <GamepadSticks axes={axes} />
        </div>
      )}

      <div data-sn-section=''>
        <div className={subtitle}>{t('input.whilePlaying')}</div>
        <div className='grid grid-cols-1 gap-x-10 lg:grid-cols-2'>
          {shortcuts.map((shortcut) => (
            <GamepadInput
              disabled={isLoading}
              key={`${shortcut.name}-${shortcut.shortcutPart ?? 'pair'}`}
              mapping={mapping}
              onChoose={(value) => choose(shortcut, value)}
              shortcut={shortcut}
            />
          ))}
        </div>
      </div>

      <div className='flex justify-end'>
        <UpdateButton preference={{ input: { gamepadMappings: { [gamepad.id]: null } } }}>
          <span className='icon-[mdi--undo]' />
          {t('emulator.resetToDefaults')}
        </UpdateButton>
      </div>
    </div>
  )
}
