import { useLocation } from 'react-router'
import { getDefaultRomsDirection, getListOrder } from '#@/constants/roms-order.ts'
import { routes } from '../../../routes.ts'
import { useSelectedGames } from '../../atoms.ts'
import { isSearchablePath } from '../../hooks/use-library-search.ts'
import { useRoms } from '../../hooks/use-roms.ts'
import { changeListSort, withQuery } from './list-filters.ts'
import { useListFilters } from './use-list-filters.ts'

export function useGameListActions() {
  const { roms } = useRoms()
  const [selectedGames, setSelectedGames] = useSelectedGames()
  const { pathname, search } = useLocation()
  const { active } = useListFilters()

  const isHistoryPage = pathname === routes.libraryHistory
  // History lists games played, with nothing to filter or sort. Everyone else has Filters and Sort; selecting games,
  // which is for deleting them, is offered to admins alone (see useGameActions), and Add to those who may add
  const shouldHideActions = isHistoryPage

  const searchParams = new URLSearchParams(search)
  // The Games page and a console's page can be searched
  const isSearchable = isSearchablePath(pathname)
  const query = isSearchable ? (searchParams.get('q') ?? '') : ''
  const sort = getListOrder(searchParams.get('sort'), Boolean(query))
  const direction = searchParams.get('direction') || getDefaultRomsDirection(sort)

  const hasRoms = roms.length > 0
  const hasSelectedGames = selectedGames.length > 0
  const canSelectAll = selectedGames.length < roms.length

  const showSortDropdown = hasRoms
  // Also with nothing listed, when a filter or the search is why, so it can be changed
  const showFilters = !isHistoryPage && (hasRoms || Boolean(query) || active.length > 0)

  function buildSortLink(params: Record<string, string>) {
    return withQuery(pathname, changeListSort(search, params))
  }

  return {
    buildSortLink,
    canSelectAll,
    direction,
    hasRoms,
    hasSelectedGames,
    isSearchable,
    pathname,
    query,
    roms,
    search,
    selectedGames,
    setSelectedGames,
    shouldHideActions,
    showFilters,
    showSortDropdown,
    sort,
  }
}
