import { Button } from '@radix-ui/themes'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { resetDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { SettingsTitle } from '../settings-title.tsx'

/** Putting this device back as it started: every emulator's options and the shaders at the app's defaults */
export function DeviceResetSettings() {
  const { t } = useTranslation()
  const [done, setDone] = useState(false)

  return (
    <div>
      <SettingsTitle>{t('deviceReset.title')}</SettingsTitle>
      <div className='text-xs text-(--gray-11)'>{t('deviceReset.note')}</div>
      <div className='mt-3 flex flex-wrap items-center gap-2'>
        <Button
          className='max-sm:flex-auto!'
          color='gray'
          onClick={() => {
            resetDeviceSettings()
            setDone(true)
          }}
          size='1'
          variant='soft'
        >
          {t('deviceReset.button')}
        </Button>
        {done ? <output className='text-xs text-(--gray-11) max-sm:w-full'>{t('deviceReset.done')}</output> : null}
      </div>
    </div>
  )
}
