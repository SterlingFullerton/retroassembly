import { Button } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { getSettingsPath, useSettingsOrigin } from '../../settings/sections.ts'

/** A console's own settings, from its page: its back arrow returns to the page */
export function ConsoleSettingsButton({ platform }: Readonly<{ platform: string }>) {
  const { t } = useTranslation()
  const { linkState } = useSettingsOrigin()
  return (
    <Button asChild title={t('nav.settings')} variant='soft'>
      <Link state={linkState} to={getSettingsPath('consoles', platform)}>
        <span className='icon-[mdi--cog]' />
        {/* On a phone's crowded line, only the cog */}
        <span className='group-data-crowded/actions:max-lg:hidden'>{t('nav.settings')}</span>
      </Link>
    </Button>
  )
}
