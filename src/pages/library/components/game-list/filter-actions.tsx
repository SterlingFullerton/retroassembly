import type { ReactNode } from 'react'
import { FiltersButton } from './filters-button.tsx'
import { SortDropdown } from './sort-dropdown.tsx'
import { useGameListActions } from './use-game-list-actions.ts'

export function FilterActions({ leading, trailing }: Readonly<{ leading?: ReactNode; trailing?: ReactNode }>) {
  const { showFilters, showSortDropdown, direction, sort, buildSortLink, query } = useGameListActions()

  return (
    <div className='ml-auto flex flex-wrap items-center justify-end gap-2'>
      {leading}
      {showFilters && <FiltersButton />}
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
