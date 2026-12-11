import { SegmentedControl } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useState, useTransition } from 'react'
import { useTranslation } from 'react-i18next'
import { getActiveGamepad } from '#@/utils/client/gamepad.ts'
import { ConfirmButtonSettings } from './confirm-button-settings.tsx'
import { GamepadInputs } from './gamepad-inputs.tsx'
import { KeyboardShortcuts } from './keyboard-shortcuts.tsx'

export function InputsSettings() {
  const { t } = useTranslation()
  // Opened on the controller's side with one in use, as it's the one in hand
  const [current, setCurrent] = useState(() => (getActiveGamepad() ? 'gamepad' : 'keyboard'))
  const [currentContent, setCurrentContent] = useState(current)

  const [isPending, startTransition] = useTransition()

  function handleTabChange(value: string) {
    setCurrent(value)
    startTransition(() => {
      setCurrentContent(value)
    })
  }

  return (
    <div className='flex flex-col gap-8'>
      <div>
        <SegmentedControl.Root onValueChange={handleTabChange} value={current}>
          <SegmentedControl.Item value='keyboard'>
            <div className='flex items-center gap-2'>
              <span className='icon-[mdi--keyboard]' /> {t('common.keyboard')}
            </div>
          </SegmentedControl.Item>
          <SegmentedControl.Item value='gamepad'>
            <div className='flex items-center gap-2'>
              <span className='icon-[mdi--gamepad]' /> {t('common.gamepad')}
            </div>
          </SegmentedControl.Item>
        </SegmentedControl.Root>

        <div className={clsx('mt-2', { 'opacity-80': isPending })}>
          {currentContent === 'keyboard' ? <KeyboardShortcuts /> : null}
          {currentContent === 'gamepad' ? <GamepadInputs /> : null}
        </div>
      </div>

      <ConfirmButtonSettings />
    </div>
  )
}
