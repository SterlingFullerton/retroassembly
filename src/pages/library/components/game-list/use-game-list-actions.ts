import { useLocation } from 'react-router'
import { getDefaultRomsDirection, getListOrder } from '#@/constants/roms-order.ts'
import { routes } from '../../../routes.ts'
import { useSelectedGames } from '../../atoms.ts'
import { isSearchablePath } from '../../hooks/use-library-search.ts'
import { useRoms } from '../../hooks/use-roms.ts'

export function useGameListActions() {
  const { roms } = useRoms()
  const [selectedGames, setSelectedGames] = useSelectedGames()
  const { pathname, search } = useLocation()

  const isHistoryPage = pathname === routes.libraryHistory
  const isFavoritesPage = pathname === routes.libraryFavorites
  // History lists games played, with nothing to filter or sort. Everyone else has Favorites, Players and Sort; selecting
  // games, which is for deleting them, is offered to admins alone (see useGameActions), and Add to those who may add
  const shouldHideActions = isHistoryPage

  const searchParams = new URLSearchParams(search)
  // The Games page and a console's page can be searched
  const isSearchable = isSearchablePath(pathname)
  const query = isSearchable ? (searchParams.get('q') ?? '') : ''
  const sort = getListOrder(searchParams.get('sort'), Boolean(query))
  const direction = searchParams.get('direction') || getDefaultRomsDirection(sort)
  const isViewingFavorites = searchParams.get('favorite') === '1'
  // The players filter (see PlayersDropdown): 2, 3 or 4, or '' for any; History lists games played, unfiltered
  const players = ['2', '3', '4'].includes(searchParams.get('players') ?? '') ? (searchParams.get('players') ?? '') : ''
  const together = searchParams.get('together') === '1'

  const hasRoms = roms.length > 0
  const hasSelectedGames = selectedGames.length > 0
  const canSelectAll = selectedGames.length < roms.length

  // Not on the Games page, which Favorites in the menu already covers; an old link with the filter on still shows it, to
  // turn it off
  const isGamesPage = pathname === routes.libraryRoms
  const showFavoriteButton = (!isFavoritesPage && !isGamesPage && (hasRoms || Boolean(query))) || isViewingFavorites
  const showSortDropdown = hasRoms
  // Also with nothing listed, when the filter is why, so it can be changed
  const showPlayersDropdown = !isHistoryPage && (hasRoms || Boolean(players))

  function buildSortLink(params: Record<string, string>) {
    const newParams = new URLSearchParams(params)
    if (isViewingFavorites) {
      newParams.set('favorite', '1')
    }
    if (query) {
      newParams.set('q', query)
    }
    if (players) {
      newParams.set('players', players)
    }
    if (together) {
      newParams.set('together', '1')
    }
    return [pathname, newParams].join('?')
  }

  function buildPlayersLink(nextPlayers: string, nextTogether: boolean) {
    const params = new URLSearchParams(search)
    params.delete('page')
    if (nextPlayers) {
      params.set('players', nextPlayers)
    } else {
      params.delete('players')
    }
    if (nextTogether) {
      params.set('together', '1')
    } else {
      params.delete('together')
    }
    return params.size > 0 ? `${pathname}?${params}` : pathname
  }

  function getFavoriteToggleLink() {
    const params = new URLSearchParams(search)
    if (isViewingFavorites) {
      params.delete('favorite')
    } else {
      params.set('favorite', '1')
    }
    const query = params.toString()
    return query ? [pathname, query].join('?') : pathname
  }

  return {
    buildPlayersLink,
    buildSortLink,
    canSelectAll,
    direction,
    getFavoriteToggleLink,
    hasRoms,
    hasSelectedGames,
    isSearchable,
    isViewingFavorites,
    pathname,
    players,
    query,
    roms,
    search,
    selectedGames,
    setSelectedGames,
    shouldHideActions,
    showFavoriteButton,
    showPlayersDropdown,
    showSortDropdown,
    sort,
    together,
  }
}
