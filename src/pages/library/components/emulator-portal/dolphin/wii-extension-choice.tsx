import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import {
  chooseWiiExtension,
  getWiiExtension,
  subscribeWiiExtension,
  type WiiExtension,
} from '#@/emulator/dolphin/wii-extension.ts'
import { choiceClass } from '#@/pages/library/components/pause-menu/menu-parts.tsx'

/**
 * Whether a Nunchuk is plugged into a Wii game's Wii Remote, kept on this device for this game, and given to the player
 * at the game's next start: it can't be changed while the game runs
 */
export function WiiExtensionChoice({ romId, title }: Readonly<{ romId: string; title: string }>) {
  const { t } = useTranslation()
  const extension = useSyncExternalStore(
    subscribeWiiExtension,
    () => getWiiExtension(romId, title),
    () => 'nunchuk' as const,
  )
  const choices: { label: string; value: WiiExtension }[] = [
    { label: t('dolphin.nunchukOn'), value: 'nunchuk' },
    { label: t('dolphin.nunchukOff'), value: 'none' },
  ]
  return (
    <fieldset className='m-0 flex min-w-0 flex-col gap-2 border-0 p-0' data-testid='wii-extension'>
      <legend className='mb-2 p-0 text-sm font-semibold tracking-wide text-white/70 uppercase'>
        {t('dolphin.nunchuk')}
      </legend>
      <div className='flex flex-wrap gap-2'>
        {choices.map(({ label, value }) => (
          <button
            aria-pressed={extension === value}
            className={choiceClass}
            data-sn-enabled
            data-sn-focus-style={JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '18px' })}
            key={value}
            onClick={() => chooseWiiExtension(romId, value)}
            type='button'
          >
            {label}
          </button>
        ))}
      </div>
      <p className='text-xs text-white/70'>{t('dolphin.nunchukNote')}</p>
    </fieldset>
  )
}
