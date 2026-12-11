import { Select } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { type GamepadShortcutMapping, getMappingValue, getShortcutOptions } from '#@/input/gamepad-mapping.ts'
import { ControlRow } from './control-row.tsx'

export interface GamepadShortcut {
  iconClass: string
  label: string
  name: string
  options: readonly string[]
  shortcutPart?: 'key' | 'prefix'
}

/** One of the controller's shortcuts while a game runs, such as the pair of buttons that pauses, and its choices */
export function GamepadInput({
  disabled,
  mapping,
  onChoose,
  shortcut,
}: Readonly<{
  disabled: boolean
  mapping: GamepadShortcutMapping
  onChoose: (value: string) => void
  shortcut: GamepadShortcut
}>) {
  const { t } = useTranslation()
  const value = getMappingValue(mapping, shortcut.name, shortcut.shortcutPart)
  return (
    <ControlRow icon={<span className={clsx('size-6', shortcut.iconClass)} />} text={shortcut.label}>
      <Select.Root onValueChange={onChoose} value={value || 'none'}>
        <Select.Trigger aria-label={shortcut.label} disabled={disabled} variant='surface' />
        <Select.Content>
          {getShortcutOptions(mapping, shortcut).map((option) => (
            <Select.Item key={option || 'none'} value={option || 'none'}>
              {option || t('common.disabled')}
            </Select.Item>
          ))}
        </Select.Content>
      </Select.Root>
    </ControlRow>
  )
}
