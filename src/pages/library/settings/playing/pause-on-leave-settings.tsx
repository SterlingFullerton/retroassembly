import { Switch } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { SettingsTitle } from '../settings-title.tsx'

/** Whether leaving a game opens its pause menu, where it waits for the player (see useSaveOnHide). Kept with the account */
export function PauseOnLeaveSettings() {
  const { t } = useTranslation()
  const { isLoading, preference, update } = usePreference()

  return (
    <div>
      <label className='flex w-full items-center justify-between gap-2'>
        <SettingsTitle className='mb-0'>{t('settings.pauseOnLeave')}</SettingsTitle>
        <Switch
          checked={preference.emulator.pauseOnLeave}
          disabled={isLoading}
          onCheckedChange={(pauseOnLeave) => update({ emulator: { pauseOnLeave } })}
        />
      </label>
      <div className='text-xs text-(--gray-11)'>{t('settings.pauseOnLeaveNote')}</div>
    </div>
  )
}
