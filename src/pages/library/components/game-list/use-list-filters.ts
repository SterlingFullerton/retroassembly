import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { routes } from '../../../routes.ts'
import {
  changeListFilters,
  clearListFilters,
  type ListFilters,
  readListFilters,
  toggleValue,
  unknownValue,
  withQuery,
} from './list-filters.ts'

/** A filter that's on, as its chip names it, and the list's address without it */
export interface ActiveFilter {
  key: string
  label: string
  to: string
}

/** The list's filters from its address, the ones that are on, and the list's address with some changed */
export function useListFilters() {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const filters = readListFilters(search)

  // The Favorites page is favorites already. The Games page leaves the filter to Favorites in the menu; an old link
  // with it on still shows it, to turn it off
  const isFavoritesPage = pathname === routes.libraryFavorites
  const offersFavorite = !isFavoritesPage && (pathname !== routes.libraryRoms || filters.favorite)

  function linkWith(change: Partial<ListFilters>) {
    return withQuery(pathname, changeListFilters(search, change))
  }

  const active: ActiveFilter[] = []
  if (filters.favorite && !isFavoritesPage) {
    active.push({ key: 'favorite', label: t('nav.favorites'), to: linkWith({ favorite: false }) })
  }
  if (filters.players) {
    active.push({
      key: 'players',
      label: t('gameList.playersAtLeast', { count: Number(filters.players) }),
      to: linkWith({ players: '' }),
    })
  }
  if (filters.together) {
    active.push({ key: 'together', label: t('gameList.playersTogetherShort'), to: linkWith({ together: false }) })
  }

  for (const genre of filters.genres) {
    active.push({
      key: `genre:${genre}`,
      label: genre === unknownValue ? t('gameList.unknownGenre') : genre,
      to: linkWith({ genres: toggleValue(filters.genres, genre) }),
    })
  }
  for (const publisher of filters.publishers) {
    active.push({
      key: `publisher:${publisher}`,
      label: publisher === unknownValue ? t('gameList.unknownPublisher') : publisher,
      to: linkWith({ publishers: toggleValue(filters.publishers, publisher) }),
    })
  }

  // History is the games played, which the genres and publishers aren't counted for
  const offersFacets = pathname !== routes.libraryHistory

  return {
    active,
    clearLink: withQuery(pathname, clearListFilters(search)),
    filters,
    isFavoritesPage,
    linkWith,
    offersFacets,
    offersFavorite,
  }
}
