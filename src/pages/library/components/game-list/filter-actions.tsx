import type { ReactNode } from 'react'
import { FavoriteButton } from './favorite-button.tsx'
import { PlayersDropdown } from './players-dropdown.tsx'
import { SortDropdown } from './sort-dropdown.tsx'
import { useGameListActions } from './use-game-list-actions.ts'

export function FilterActions({ leading, trailing }: Readonly<{ leading?: ReactNode; trailing?: ReactNode }>) {
  const {
    showFavoriteButton,
    showSortDropdown,
    isViewingFavorites,
    getFavoriteToggleLink,
    direction,
    sort,
    buildSortLink,
    query,
    buildPlayersLink,
    players,
    showPlayersDropdown,
    together,
  } = useGameListActions()

  return (
    <div className='ml-auto flex flex-wrap items-center justify-end gap-2'>
      {leading}
      {showFavoriteButton && (
        <FavoriteButton isViewingFavorites={isViewingFavorites} getToggleLink={getFavoriteToggleLink} />
      )}
      {showPlayersDropdown && (
        <PlayersDropdown buildPlayersLink={buildPlayersLink} players={players} together={together} />
      )}
      {showSortDropdown && (
        <SortDropdown
          buildSortLink={buildSortLink}
          currentDirection={direction}
          currentSort={sort}
          searching={Boolean(query)}
        />
      )}
      {trailing}
    </div>
  )
}
