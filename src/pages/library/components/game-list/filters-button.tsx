import { Button, Dialog } from '@radix-ui/themes'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DialogRoot } from '../dialog-root.tsx'
import { FiltersDialog } from './filters-dialog.tsx'
import { useListFilters } from './use-list-filters.ts'

/** Opens the list's filters, and says how many are on */
export function FiltersButton() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const { active } = useListFilters()
  const count = active.length

  return (
    <DialogRoot onOpenChange={setOpen} open={open}>
      <Dialog.Trigger>
        <Button
          aria-label={count ? t('gameList.filtersCount', { count }) : t('gameList.filters')}
          data-testid='filters-button'
          type='button'
          variant={count ? 'solid' : 'soft'}
        >
          <span className='icon-[mdi--filter-variant]' />
          {/* On a phone's crowded line, only the icon and the count */}
          <span className='group-data-crowded/actions:max-lg:hidden'>{t('gameList.filters')}</span>
          {count ? (
            <span className='rounded-full bg-white/25 px-1.5 text-xs leading-5 font-semibold tabular-nums'>
              {count}
            </span>
          ) : null}
        </Button>
      </Dialog.Trigger>
      {open ? <FiltersDialog /> : null}
    </DialogRoot>
  )
}
