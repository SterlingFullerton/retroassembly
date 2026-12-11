import { clsx } from 'clsx'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  bindPadButton,
  getPersistentMapping,
  getUnmappedButtons,
  type PadLevels,
  setShortcut,
} from '#@/input/gamepad-mapping.ts'
import { useGamepadMapping } from '#@/pages/library/hooks/use-gamepad-mapping.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { UpdateButton } from '../update-button.tsx'
import { BindingPrompt } from './binding-prompt.tsx'
import { GamepadInput, type GamepadInputButton } from './gamepad-input.tsx'
import { GamepadLiveButtons } from './gamepad-live-buttons.tsx'
import { GamepadSticks } from './gamepad-sticks.tsx'
import { useBindingListener } from './use-binding-listener.ts'

const subtitle = 'mb-1.5 text-xs font-semibold tracking-wider text-(--gray-11) uppercase'
const pill = 'rounded border-2 border-current px-1.5 py-0.5 leading-none'

function named(name: string, label: string): GamepadInputButton {
  return { iconNode: <span className={pill}>{label}</span>, label, name }
}

function pictured(name: string, iconClass: string, label: string): GamepadInputButton {
  return { iconClass, label, name, text: label }
}

/**
 * Player 1's controller, button by button: each row is pressed, then given the controller's button that plays it, and
 * lights while that button is held, filled by how far it's pressed, so the rows are also the test that every button
 * reaches the app
 */
export function GamepadMapping({ gamepad, levels }: Readonly<{ gamepad: Gamepad; levels: PadLevels }>) {
  const { t } = useTranslation()
  const { isLoading, update } = usePreference()
  const mapping = useGamepadMapping()
  const [listening, setListening] = useState<{ name: string }>()
  const actions = useRef<HTMLSpanElement>(null)
  const standard = gamepad.mapping === 'standard'

  async function save(changed: Record<string, unknown>) {
    setListening(undefined)
    await update({ input: { gamepadMappings: { [gamepad.id]: changed } } })
  }

  async function bind(button: number) {
    if (listening && !isLoading) {
      await save(bindPadButton(mapping, listening.name, button))
    }
  }

  async function clear() {
    if (listening && !isLoading) {
      await save({ ...getPersistentMapping(mapping), [listening.name]: null })
    }
  }

  async function choose(button: GamepadInputButton, value: string) {
    if (!isLoading) {
      await save(setShortcut(mapping, { ...button, value: value === 'none' ? '' : value }))
    }
  }

  useBindingListener({
    actions,
    listening: Boolean(listening),
    onButton: bind,
    onStop: () => setListening(undefined),
  })

  const groups: { buttons: GamepadInputButton[]; title?: string }[] = [
    {
      buttons: [
        pictured('input_player1_up_btn', 'icon-[mdi--gamepad-up]', t('input.up')),
        pictured('input_player1_down_btn', 'icon-[mdi--gamepad-down]', t('input.down')),
        pictured('input_player1_left_btn', 'icon-[mdi--gamepad-left]', t('input.left')),
        pictured('input_player1_right_btn', 'icon-[mdi--gamepad-right]', t('input.right')),
        pictured('input_player1_a_btn', 'icon-[mdi--gamepad-circle-right]', t('input.buttonA')),
        pictured('input_player1_b_btn', 'icon-[mdi--gamepad-circle-down]', t('input.buttonB')),
        pictured('input_player1_x_btn', 'icon-[mdi--gamepad-circle-up]', t('input.buttonX')),
        pictured('input_player1_y_btn', 'icon-[mdi--gamepad-circle-left]', t('input.buttonY')),
      ],
    },
    {
      buttons: [
        named('input_player1_l1_btn', 'L1'),
        named('input_player1_r1_btn', 'R1'),
        named('input_player1_l2_btn', 'L2'),
        named('input_player1_r2_btn', 'R2'),
        named('input_player1_l3_btn', 'L3'),
        named('input_player1_r3_btn', 'R3'),
        named('input_player1_select_btn', 'Select'),
        named('input_player1_start_btn', 'Start'),
      ],
    },
    {
      buttons: [
        {
          iconClass: 'icon-[mdi--pause]',
          label: t('emulator.pause'),
          name: '$pause',
          options: ['L1 + R1', 'L2 + R2', 'L3 + R3', 'Select + Start', 'Down + Select', 'Down + Start'],
          text: t('emulator.pause'),
        },
        {
          iconClass: 'icon-[mdi--thunder]',
          label: t('emulator.prefix'),
          name: '$fast_forward',
          options: ['', 'Select'],
          shortcutPart: 'prefix',
          text: t('emulator.prefix'),
        },
      ],
      title: t('input.whilePlaying'),
    },
    {
      buttons: [
        {
          iconClass: 'icon-[mdi--rewind]',
          label: t('emulator.rewind'),
          name: '$rewind',
          options: ['L1', 'L2'],
          shortcutPart: 'key',
          text: t('emulator.rewind'),
        },
        {
          iconClass: 'icon-[mdi--fast-forward]',
          label: t('emulator.fastForward'),
          name: '$fast_forward',
          options: ['R1', 'R2'],
          shortcutPart: 'key',
          text: t('emulator.fastForward'),
        },
      ],
    },
  ]

  const unmapped = getUnmappedButtons(mapping, gamepad.buttons.length)

  return (
    <div className='flex flex-col gap-4'>
      <div className='grid grid-cols-1 gap-x-10 lg:grid-cols-2'>
        {groups.map(({ buttons, title }, index) => (
          <div key={`${buttons[0].name}-${buttons[0].shortcutPart ?? 'mapping'}`}>
            {/* The shortcuts' second column has no title, and on a computer keeps the room of one to line up */}
            {index > 1 ? (
              <div
                className={clsx('mt-4 mb-1 min-h-4 text-xs font-semibold tracking-wider text-(--gray-11) uppercase', {
                  'max-lg:hidden': !title,
                })}
              >
                {title}
              </div>
            ) : null}
            {buttons.map((button) => {
              const waiting = listening?.name === button.name && !button.options
              return (
                <GamepadInput
                  button={button}
                  disabled={isLoading}
                  levels={levels.buttons}
                  key={`${button.name}-${button.shortcutPart ?? 'mapping'}`}
                  listening={waiting}
                  mapping={mapping}
                  note={
                    waiting ? (
                      <BindingPrompt
                        actions={actions}
                        disabled={isLoading}
                        message={t('settings.pressButtonFor', { button: button.label })}
                        onCancel={() => setListening(undefined)}
                        onClear={clear}
                      />
                    ) : null
                  }
                  onChoose={(value) => choose(button, value)}
                  onPick={() => setListening(waiting ? undefined : { name: button.name })}
                  standard={standard}
                />
              )
            })}
          </div>
        ))}
      </div>

      <div className='flex flex-wrap gap-x-10 gap-y-4'>
        {unmapped.length > 0 ? (
          <div>
            <div className={subtitle}>{t('gamepad.otherButtons')}</div>
            <GamepadLiveButtons buttons={unmapped} levels={levels.buttons} standard={standard} />
          </div>
        ) : null}
        {levels.axes.length > 1 ? (
          <div>
            <div className={subtitle}>{t('gamepad.sticks')}</div>
            <GamepadSticks axes={levels.axes} standard={standard} />
          </div>
        ) : null}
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
