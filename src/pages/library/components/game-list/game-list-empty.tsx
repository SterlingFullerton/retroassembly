import { Trans, useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { metadata } from '#@/constants/metadata.ts'
import { routes } from '#@/pages/routes.ts'
import { getPlatformIcon } from '#@/utils/client/library.ts'
import { usePlatform } from '../../hooks/use-platform.ts'
import { UploadButton } from '../../platform/components/upload-button.tsx'
import { UploadSelectButton } from '../../platform/components/upload-select-button.tsx'
import { GetStartedLine } from '../get-started-line.tsx'
import { HomeLinkButton } from './home-link-button.tsx'
import { useGameListActions } from './use-game-list-actions.ts'

export function GameListEmpty() {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const platform = usePlatform()

  const isLibrary = pathname === routes.libraryRoms || pathname === routes.libraryHome
  const isHistory = pathname === routes.libraryHistory
  const isFavorites = pathname === routes.libraryFavorites
  const favorite = new URLSearchParams(search).get('favorite') === '1'
  const { query } = useGameListActions()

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
              i18nKey={favorite ? 'empty.noFavoriteGamesForPlatform' : 'empty.noGamesForPlatform'}
              values={{
                platform: t(platform.displayNameI18nKey),
              }}
            />
          </div>
          {favorite ? null : (
            <div className='flex items-center gap-2.5 text-(--gray-11)'>
              <GetStartedLine button={<UploadButton platform={platform?.name} variant='solid' />} />
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}
