import { useTranslation } from 'react-i18next'
import { useAgo } from '#@/pages/library/platform/rom/components/use-ago.ts'
import { formatPlaytime } from '#@/pages/library/profile/stats-format.ts'
import { StatsHeading, Total, useAccountStats } from '#@/pages/library/profile/stats-parts.tsx'

/** For an admin, a short look at what an account has played: its full stats are the player's own, under History */
export function AccountStatsSummary({ userId }: Readonly<{ userId: string }>) {
  const { i18n, t } = useTranslation()
  const ago = useAgo()
  const { data: stats } = useAccountStats(userId)
  let lastPlayed: string | undefined
  if (stats) {
    lastPlayed = stats.lastPlayedAt ? ago(stats.lastPlayedAt) : t('common.never')
  }
  return (
    <section className='lg:max-w-xl'>
      <StatsHeading icon='icon-[mdi--chart-box-outline]'>{t('accountStats.title')}</StatsHeading>
      {/* Two to a row: beside the list of accounts the panel is narrow, and "Last played" says something like "3 days
          ago", which four to a row cut short */}
      <div className='grid grid-cols-2 gap-2'>
        <Total
          label={t('accountStats.playtime')}
          value={stats ? formatPlaytime(stats.playSeconds, i18n.language) : undefined}
        />
        <Total label={t('accountStats.gamesPlayed')} value={stats?.gamesPlayed.toLocaleString(i18n.language)} />
        <Total label={t('accountStats.launches')} value={stats?.gamesStarted.toLocaleString(i18n.language)} />
        <Total label={t('accountStats.lastPlayed')} value={lastPlayed} />
      </div>
    </section>
  )
}
