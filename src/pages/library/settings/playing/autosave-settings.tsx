import { Select } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { SettingsTitle } from '../settings-title.tsx'

/** Seconds between automatic snapshots; 0 turns them off */
const INTERVAL_OPTIONS = [0, 10, 20, 30, 40, 50, 60] as const

export function AutosaveSettings() {
  const { env } = useGlobalLoaderData()
  const { t } = useTranslation()
  const { isLoading, preference, update } = usePreference()
  const interval = preference.emulator.autoSaveInterval

  async function handleIntervalChange(value: string) {
    const newInterval = value === '0' ? 0 : Math.trunc(Number(value))
    if (newInterval !== interval) {
      await update({
        emulator: {
          autoSaveInterval: newInterval,
        },
      })
    }
  }

  return (
    <div>
      <SettingsTitle>{t('emulator.snapshots')}</SettingsTitle>
      <div>
        <div className='flex flex-col divide-y divide-(--gray-a4) *:py-2.5'>
          <div>
            <SettingsTitle className='mb-0 justify-between text-base font-normal'>
              {t('settings.autoSaveInterval')}
              <Select.Root onValueChange={handleIntervalChange} value={String(interval)}>
                <Select.Trigger disabled={isLoading} />
                <Select.Content>
                  {INTERVAL_OPTIONS.map((value) => (
                    <Select.Item key={value} value={String(value)}>
                      {value === 0 ? t('common.disabled') : `${value} ${t('common.seconds')}`}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </SettingsTitle>
            <div className='text-xs text-(--gray-11)'>
              {t('emulator.autoSaveSlotsDescription', {
                count: Number(env.MAX_AUTO_STATES),
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
