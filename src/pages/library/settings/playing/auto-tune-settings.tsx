import { Button, Switch } from '@radix-ui/themes'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { resetDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { forgetTuning, setAutoTuneEnabled, useTuneStore } from '#@/pages/library/hooks/use-auto-tune.ts'
import { SettingsTitle } from '../settings-title.tsx'

/**
 * Auto-tuning's switch, and putting this device back as it started: forgetting what auto-tuning learned, or every
 * emulator's options and the shaders back to the app's defaults. All of it is this device's alone
 */
export function AutoTuneSettings() {
  const { t } = useTranslation()
  const { enabled, games } = useTuneStore()
  const [done, setDone] = useState<'forgot' | 'reset'>()
  const learned = Object.values(games).some(({ level }) => level > 0)

  return (
    <div>
      <label className='flex w-full items-center justify-between gap-2'>
        <SettingsTitle className='mb-0'>{t('autoTune.title')}</SettingsTitle>
        <Switch checked={enabled} onCheckedChange={setAutoTuneEnabled} />
      </label>
      <div className='text-xs text-(--gray-11)'>{t('autoTune.note')}</div>
      <div className='mt-1 text-xs text-(--gray-11)'>{t('autoTune.testHint')}</div>
      {/* On a phone the two share the row, lining up with the controls above */}
      <div className='mt-3 flex flex-wrap items-center gap-2'>
        <Button
          className='max-sm:flex-auto!'
          disabled={!learned}
          onClick={() => {
            forgetTuning()
            setDone('forgot')
          }}
          size='1'
          variant='soft'
        >
          {t('autoTune.forget')}
        </Button>
        <Button
          className='max-sm:flex-auto!'
          color='gray'
          onClick={() => {
            resetDeviceSettings()
            forgetTuning()
            setDone('reset')
          }}
          size='1'
          variant='soft'
        >
          {t('autoTune.resetDevice')}
        </Button>
        {done ? (
          <output className='text-xs text-(--gray-11) max-sm:w-full'>
            {done === 'forgot' ? t('autoTune.forgotten') : t('autoTune.deviceReset')}
          </output>
        ) : null}
      </div>
    </div>
  )
}
