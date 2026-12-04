import { Select, Switch } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { defaultPreference } from '#@/constants/preference.ts'
import { guestLooks, isGuestLook } from '#@/emulator/guest-look.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { routes } from '#@/pages/routes.ts'
import { SettingsTitle } from '../settings-title.tsx'

// The countdown's lengths to choose from, in seconds; 0 is none
const countdowns = [0, 3, 5]

/**
 * Playing together: how a game is shared and where shared games are joined, and, for a game this player shares,
 * whether a friend's pause pauses it for everyone and the countdown on every screen before it runs again
 */
export function PlayTogetherSettings() {
  const { t } = useTranslation()
  const { isLoading, preference, update } = usePreference()
  const playTogether = preference.emulator.playTogether ?? defaultPreference.emulator.playTogether
  const { pauseForEveryone, resumeCountdown } = playTogether
  const guestLook = playTogether.guestLook ?? 'off'
  const hostScreen = playTogether.hostScreen ?? 'shader'

  return (
    <div>
      <SettingsTitle>{t('pauseMenu.playTogether')}</SettingsTitle>
      <div className='text-xs text-(--gray-11)'>{t('playTogether.settingsNote')}</div>
      <Link
        className='mt-3 inline-block text-sm text-(--accent-11) underline'
        data-sn-enabled=''
        to={routes.libraryJoin}
      >
        {t('nav.joinGame')}
      </Link>
      <div className='mt-3 flex flex-col divide-y divide-(--gray-a4) *:py-2.5'>
        <div>
          <label className='flex w-full items-center justify-between gap-2'>
            <SettingsTitle className='mb-0 text-base font-normal'>{t('playTogether.pauseForEveryone')}</SettingsTitle>
            <Switch
              checked={pauseForEveryone}
              disabled={isLoading}
              onCheckedChange={(checked) => update({ emulator: { playTogether: { pauseForEveryone: checked } } })}
            />
          </label>
          <div className='text-xs text-(--gray-11)'>{t('playTogether.pauseForEveryoneNote')}</div>
        </div>
        <div>
          <SettingsTitle className='mb-0 justify-between text-base font-normal'>
            {t('playTogether.resumeCountdown')}
            <Select.Root
              onValueChange={(value) => update({ emulator: { playTogether: { resumeCountdown: Number(value) } } })}
              value={String(resumeCountdown)}
            >
              <Select.Trigger disabled={isLoading} />
              <Select.Content>
                {countdowns.map((seconds) => (
                  <Select.Item key={seconds} value={String(seconds)}>
                    {seconds === 0 ? t('common.disabled') : `${seconds} ${t('common.seconds')}`}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </SettingsTitle>
          <div className='text-xs text-(--gray-11)'>{t('playTogether.resumeCountdownNote')}</div>
        </div>
        <div>
          <SettingsTitle className='mb-0 justify-between text-base font-normal'>
            {t('playTogether.hostScreen')}
            <Select.Root
              onValueChange={async (value) => {
                if (value === 'look' || value === 'shader') {
                  await update({ emulator: { playTogether: { hostScreen: value } } })
                }
              }}
              value={hostScreen}
            >
              <Select.Trigger disabled={isLoading} />
              <Select.Content>
                {(['shader', 'look'] as const).map((screen) => (
                  <Select.Item key={screen} value={screen}>
                    {t(`playTogether.hostScreens.${screen}`)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </SettingsTitle>
          <div className='text-xs text-(--gray-11)'>{t('playTogether.hostScreenNote')}</div>
        </div>
        <div>
          <SettingsTitle className='mb-0 justify-between text-base font-normal'>
            {t('playTogether.look')}
            <Select.Root
              onValueChange={async (value) => {
                if (isGuestLook(value)) {
                  await update({ emulator: { playTogether: { guestLook: value } } })
                }
              }}
              value={guestLook}
            >
              <Select.Trigger disabled={isLoading} />
              <Select.Content>
                {guestLooks.map((look) => (
                  <Select.Item key={look} value={look}>
                    {t(`playTogether.looks.${look}`)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </SettingsTitle>
          <div className='text-xs text-(--gray-11)'>{t('playTogether.lookNote')}</div>
        </div>
      </div>
    </div>
  )
}
