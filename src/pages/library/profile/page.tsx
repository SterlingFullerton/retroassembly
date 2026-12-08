import { Button, Text } from '@radix-ui/themes'
import { DateTime } from 'luxon'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { getSettingsPath, useSettingsOrigin } from '../settings/sections.ts'
import { consoleName, formatPlaytime } from './stats-format.ts'
import { GameRow, Groups, StatsHeading, Total, useAccountStats } from './stats-parts.tsx'

// Genres shown, most played first; every console is
const genreCount = 10

/** The signed-in user's own page: who they are, since when they've played, and what they've played */
export default function ProfilePage() {
  const { i18n, t } = useTranslation()
  const { currentUser } = useGlobalLoaderData()
  const username = currentUser && 'username' in currentUser ? currentUser.username : ''
  const { linkState } = useSettingsOrigin()
  const { data: stats } = useAccountStats('current')
  function number(value?: number) {
    return value === undefined ? undefined : value.toLocaleString(i18n.language)
  }
  const played = Boolean(stats && (stats.gamesStarted > 0 || stats.playSeconds > 0))
  const since = stats?.firstPlayedAt
    ? DateTime.fromISO(stats.firstPlayedAt).setLocale(i18n.language).toLocaleString({ month: 'long', year: 'numeric' })
    : undefined

  return (
    <div className='flex min-h-full w-full flex-col gap-6 p-4 lg:px-8 lg:pt-8'>
      <header className='flex flex-wrap items-center gap-4' data-sn-section=''>
        <span className='grid size-14 shrink-0 place-items-center rounded-full bg-(--accent-9) text-xl font-semibold text-white uppercase sm:size-16 sm:text-2xl'>
          {username.trim().charAt(0) || <span className='icon-[mdi--account]' />}
        </span>
        <div className='min-w-0 flex-1'>
          <h1 className='truncate text-2xl font-semibold sm:text-3xl'>{username}</h1>
          {since ? (
            <Text className='text-(--gray-11)' size='2'>
              {t('profile.playingSince', { date: since })}
            </Text>
          ) : null}
        </div>
        <Button asChild className='max-sm:w-full!' variant='soft'>
          <Link state={linkState} to={getSettingsPath('account')}>
            <span className='icon-[mdi--account-cog]' />
            {t('auth.accountSettings')}
          </Link>
        </Button>
      </header>

      <div className='grid grid-cols-2 gap-2 md:grid-cols-5'>
        <Total
          className='col-span-2 md:col-span-1'
          label={t('accountStats.playtime')}
          value={stats ? formatPlaytime(stats.playSeconds, i18n.language) : undefined}
        />
        <Total label={t('accountStats.gamesPlayed')} value={number(stats?.gamesPlayed)} />
        <Total label={t('accountStats.launches')} value={number(stats?.gamesStarted)} />
        <Total label={t('accountStats.saveStates')} value={number(stats?.saveStates)} />
        <Total label={t('accountStats.favorites')} value={number(stats?.favorites)} />
      </div>

      {stats && !played ? (
        <Text className='text-(--gray-11)' size='2'>
          {t('accountStats.noGames')}
        </Text>
      ) : null}

      {/* One column on a phone, which a long game name can't widen: the name is cut short in its row instead */}
      {stats && played ? (
        <div className='grid grid-cols-1 gap-6 lg:grid-cols-2'>
          {stats.mostPlayed.length > 0 ? (
            <section>
              <StatsHeading icon='icon-[mdi--trophy-outline]'>{t('accountStats.mostPlayed')}</StatsHeading>
              <ol className='-mx-1.5 flex flex-col'>
                {stats.mostPlayed.map((game) => (
                  <GameRow
                    detail={
                      game.seconds > 0
                        ? formatPlaytime(game.seconds, i18n.language)
                        : t('accountStats.plays', { count: game.launches })
                    }
                    game={game}
                    key={game.rom.id}
                  />
                ))}
              </ol>
            </section>
          ) : null}
          <div className='flex flex-col gap-6'>
            {stats.consoles.length > 0 ? (
              <section>
                <StatsHeading icon='icon-[mdi--gamepad-variant-outline]'>{t('accountStats.consoles')}</StatsHeading>
                <Groups groups={stats.consoles} name={({ name }) => consoleName(name, t)} />
              </section>
            ) : null}
            {stats.genres.length > 0 ? (
              <section>
                <StatsHeading icon='icon-[mdi--tag-outline]'>{t('accountStats.genres')}</StatsHeading>
                <Groups groups={stats.genres} limit={genreCount} name={({ name }) => name} />
              </section>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
