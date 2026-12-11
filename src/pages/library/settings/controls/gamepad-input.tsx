import { Select } from '@radix-ui/themes'
import { clsx } from 'clsx'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  type GamepadShortcutMapping,
  getMappingValue,
  getPadButtonName,
  getShortcutOptions,
} from '#@/input/gamepad-mapping.ts'
import { BindingButton } from './binding-button.tsx'
import { ControlRow } from './control-row.tsx'

export interface GamepadInputButton {
  iconClass?: string
  iconNode?: ReactNode
  /** Its name for a screen reader, and for what's asked while it waits */
  label: string
  name: string
  /** A shortcut's choices: the row is a menu, not a button to be given */
  options?: readonly string[]
  shortcutPart?: 'key' | 'prefix'
  /** Its name written beside its picture */
  text?: string
}

/**
 * One of player 1's buttons, on the controller's button that plays it, lit while that's held; or a shortcut and its
 * choices
 */
export function GamepadInput({
  button,
  disabled,
  levels,
  listening,
  mapping,
  note,
  onChoose,
  onPick,
  standard,
}: Readonly<{
  button: GamepadInputButton
  disabled: boolean
  levels: number[]
  listening: boolean
  mapping: GamepadShortcutMapping
  note?: ReactNode
  onChoose: (value: string) => void
  onPick: () => void
  standard: boolean
}>) {
  const { t } = useTranslation()
  const value = getMappingValue(mapping, button.name, button.shortcutPart)
  const icon = button.iconClass ? <span className={clsx('size-6', button.iconClass)} /> : button.iconNode

  if (button.options) {
    return (
      <ControlRow icon={icon} text={button.text}>
        <Select.Root onValueChange={onChoose} value={value || 'none'}>
          <Select.Trigger aria-label={button.label} disabled={disabled} variant='surface' />
          <Select.Content>
            {getShortcutOptions(mapping, button).map((option) => (
              <Select.Item key={option || 'none'} value={option || 'none'}>
                {option || t('common.disabled')}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>
      </ControlRow>
    )
  }

  const shown = getPadButtonName(value, standard)
  return (
    <ControlRow icon={icon} note={note} text={button.text}>
      <BindingButton
        label={button.label}
        level={value === '' ? 0 : (levels[Number(value)] ?? 0)}
        listening={listening}
        onPick={onPick}
        value={shown.name}
      >
        {shown.icon ? <span className={clsx('size-5', shown.icon)} /> : undefined}
      </BindingButton>
    </ControlRow>
  )
}
