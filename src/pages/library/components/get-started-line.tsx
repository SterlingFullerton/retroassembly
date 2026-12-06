import type { ReactElement } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { usePermissions } from '../hooks/use-permissions.ts'

/**
 * Under an empty library, console or Home: how to add the first games, with the button that does it, for someone who
 * can. A player, who can't, is told who does
 */
export function GetStartedLine({ button }: Readonly<{ button: ReactElement }>) {
  const { t } = useTranslation()
  const { canAddGames } = usePermissions()
  if (!canAddGames) {
    return t('empty.gamesAddedByOthers')
  }
  return <Trans components={{ 1: button }} i18nKey='empty.uploadRomsToGetStarted' />
}
