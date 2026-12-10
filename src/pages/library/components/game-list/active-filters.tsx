import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useListFilters } from './use-list-filters.ts'

/**
 * The filters that are on, above the list: each a chip that takes it off, and Clear all. Nothing when none is on.
 * `flush`, on a phone, lines it up with the page's edges, as the line above it is
 */
export function ActiveFilters({ flush }: Readonly<{ flush?: boolean }>) {
  const { t } = useTranslation()
  const { active, clearLink } = useListFilters()

  if (active.length === 0) {
    return null
  }

  return (
    <ul
      aria-label={t('gameList.filters')}
      className={clsx('mt-3 flex flex-wrap items-center gap-2 px-4', { 'max-lg:px-0': flush })}
      data-sn-section=''
      data-testid='active-filters'
    >
      {active.map(({ key, label, to }) => (
        <li className='flex' key={key}>
          <Link
            aria-label={t('gameList.removeFilter', { filter: label })}
            className='inline-flex items-center gap-1 rounded-full bg-(--accent-3) py-1 pr-2 pl-3 text-sm text-(--accent-11) hover:bg-(--accent-4)'
            preventScrollReset
            title={t('gameList.removeFilter', { filter: label })}
            to={to}
          >
            {label}
            <span className='icon-[mdi--close] size-4' />
          </Link>
        </li>
      ))}
      <li className='flex'>
        <Link
          className='rounded-full px-2 py-1 text-sm text-(--gray-11) underline-offset-2 hover:underline'
          preventScrollReset
          to={clearLink}
        >
          {t('gameList.clearFilters')}
        </Link>
      </li>
    </ul>
  )
}
