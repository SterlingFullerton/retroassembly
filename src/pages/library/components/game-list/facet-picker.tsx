import { TextField } from '@radix-ui/themes'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FacetValue } from '#@/api/types.ts'
import { FilterOption } from './filter-option.tsx'
import { toggleValue, unknownValue } from './list-filters.ts'

interface FacetPickerProps {
  chosen: string[]
  /** The list's address with these chosen */
  linkWith: (chosen: string[]) => string
  name: string
  testId: string
  unknownLabel: string
  values: FacetValue[] | undefined
}

/** Past this many, a filter's values get a search box */
const searchFrom = 10

/**
 * A filter with many values, any number of which can be chosen: each with how many of the list's games have it, and a
 * search box over them when there are many. A value chosen from an old link that the list no longer has is still
 * shown, to take off
 */
export function FacetPicker({ chosen, linkWith, name, testId, unknownLabel, values }: Readonly<FacetPickerProps>) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')

  if (!values) {
    return <div className='text-sm text-(--gray-10)'>{t('emulator.loading')}</div>
  }

  const known = new Set(values.map(({ value }) => value))
  const all = [...chosen.filter((value) => !known.has(value)).map((value) => ({ count: 0, value })), ...values]
  function labelOf(value: string) {
    return value === unknownValue ? unknownLabel : value
  }
  const wanted = search.trim().toLowerCase()
  const shown = wanted ? all.filter(({ value }) => labelOf(value).toLowerCase().includes(wanted)) : all

  return (
    <div className='flex flex-col gap-2' data-testid={testId}>
      {all.length > searchFrom ? (
        <TextField.Root
          aria-label={`${t('common.search')}: ${name}`}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('common.search')}
          type='search'
          value={search}
        >
          <TextField.Slot>
            <span className='icon-[mdi--magnify]' />
          </TextField.Slot>
        </TextField.Root>
      ) : null}
      <div className='flex max-h-44 flex-wrap gap-2 overflow-y-auto p-0.5'>
        {shown.map(({ count, value }) => (
          <FilterOption key={value} pressed={chosen.includes(value)} to={linkWith(toggleValue(chosen, value))}>
            {labelOf(value)}
            <span className='text-xs tabular-nums opacity-70'>{count}</span>
          </FilterOption>
        ))}
        {shown.length === 0 ? <div className='text-sm text-(--gray-10)'>{t('gameList.noFilterValues')}</div> : null}
      </div>
    </div>
  )
}
