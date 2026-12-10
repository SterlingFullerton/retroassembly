import { Button } from '@radix-ui/themes'
import { Trans, useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { metadata } from '#@/constants/metadata.ts'
import { routes } from '#@/pages/routes.ts'
import { getPlatformIcon } from '#@/utils/client/library.ts'
import { usePlatform } from '../../hooks/use-platform.ts'
import { UploadButton } from '../../platform/components/upload-button.tsx'
import { UploadSelectButton } from '../../platform/components/upload-select-button.tsx'
import { GetStartedLine } from '../get-started-line.tsx'
import { HomeLinkButton } from './home-link-button.tsx'
import { useGameListActions } from './use-game-list-actions.ts'
import { useListFilters } from './use-list-filters.ts'

export function GameListEmpty() {
  const { i18n, t } = useTranslation()
  const { pathname } = useLocation()
  const platform = usePlatform()

  const isLibrary = pathname === routes.libraryRoms || pathname === routes.libraryHome
  const isHistory = pathname === routes.libraryHistory
  const isFavorites = pathname === routes.libraryFavorites
  const { query } = useGameListActions()
  const { active, clearLink } = useListFilters()

  // Nothing passes the filters: they are named, with a way to take them off, rather than the page said to be empty
  if (active.length > 0) {
    const filters = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(active.map(({ label }) => label))
    return (
      <div
        className='flex flex-col items-center justify-center gap-3 py-16 text-center text-sm lg:text-xl'
        data-sn-section=''
        data-testid='no-filter-matches'
      >
        <span className='icon-[mdi--filter-remove-outline] size-32 text-zinc-300' />
        <div className='text-(--gray-11)'>
          {query ? t('empty.noSearchMatchesFiltered', { filters, query }) : t('empty.noFilterMatches', { filters })}
        </div>
        <Button asChild variant='soft'>
          <Link preventScrollReset to={clearLink}>
            {t('gameList.clearFilters')}
          </Link>
        </Button>
      </div>
    )
  }

  if (query) {
    return (
      <div className='flex flex-col items-center justify-center gap-2 py-16 text-sm lg:text-xl'>
        <span className='icon-[mdi--magnify-remove-outline] size-32 text-zinc-300' />
        <div className='text-(--gray-11)'>{t('empty.noSearchMatches', { query })}</div>
      </div>
    )
  }

  return (
    <div className='flex flex-col items-center justify-center gap-2 py-16 text-sm lg:text-xl'>
      <span className='icon-[mdi--package-variant] size-32 text-zinc-300' />
      {isLibrary ? (
        <>
          <div className='text-(--gray-11)'>
            {t('home.welcomeWithDescription', {
              title: metadata.title,
            })}
          </div>
          <div className='inline-flex items-center gap-2.5 text-(--gray-11)'>
            {/* The button is the sentence's verb, sitting inside it in every locale's word order, so it's the solid
                variant — a clear call to action, not a washed-out chip that reads as a glitch mid-sentence */}
            <GetStartedLine button={<UploadSelectButton variant='solid' />} />
          </div>
        </>
      ) : null}

      {isHistory ? (
        <>
          <div className='text-(--gray-11)'>{t('empty.noGamesPlayed')}</div>
          <div className='inline-flex items-center gap-2.5 text-(--gray-11)'>
            <Trans components={{ 1: <HomeLinkButton /> }} i18nKey='library.playSomeGamesFromLibrary' />
          </div>
        </>
      ) : null}

      {isFavorites ? <div className='text-(--gray-11)'>{t('empty.favoritesDescription')}</div> : null}

      {platform ? (
        <>
          <div className='flex items-center gap-1 text-(--gray-11)'>
            <Trans
              components={{
                1: (
                  <img
                    alt={t(platform.displayNameI18nKey)}
                    className='hidden size-7 lg:inline-block'
                    loading='lazy'
                    src={getPlatformIcon(platform.name)}
                  />
                ),
              }}
              i18nKey='empty.noGamesForPlatform'
              values={{
                platform: t(platform.displayNameI18nKey),
              }}
            />
          </div>
          <div className='flex items-center gap-2.5 text-(--gray-11)'>
            <GetStartedLine button={<UploadButton platform={platform?.name} variant='solid' />} />
          </div>
        </>
      ) : null}
    </div>
  )
}
