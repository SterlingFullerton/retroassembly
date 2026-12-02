import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { routes } from '#@/pages/routes.ts'
import { SettingsTitle } from '../settings-title.tsx'

/** Playing together: how a game is shared, and where shared games are joined */
export function PlayTogetherSettings() {
  const { t } = useTranslation()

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
    </div>
  )
}
