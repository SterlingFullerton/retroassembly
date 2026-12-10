import { Button, Dialog } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { DialogCloseButton } from '../dialog-close-button.tsx'
import { FilterOption } from './filter-option.tsx'
import { FilterSection } from './filter-section.tsx'
import { playersChoices } from './list-filters.ts'
import { useListFilters } from './use-list-filters.ts'

/**
 * The list's filters, each under its name. On a phone it's a sheet at the bottom of the screen (see globals.css). The
 * list changes behind it with every choice, and the chips above the list say what's on once it's closed
 */
export function FiltersDialog() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { active, clearLink, filters, linkWith, offersFavorite } = useListFilters()

  async function clear() {
    await navigate(clearLink, { preventScrollReset: true, replace: true })
  }

  return (
    <Dialog.Content
      aria-describedby={undefined}
      className='filters-dialog'
      data-testid='filters-dialog'
      maxWidth='30rem'
    >
      <Dialog.Title>{t('gameList.filters')}</Dialog.Title>

      <div className='filters-scroll flex max-h-[60vh] flex-col gap-5 overflow-y-auto p-1'>
        {offersFavorite ? (
          <FilterSection title={t('nav.favorites')}>
            <div className='flex flex-wrap gap-2'>
              <FilterOption pressed={filters.favorite} to={linkWith({ favorite: !filters.favorite })}>
                <span className={filters.favorite ? 'icon-[mdi--heart]' : 'icon-[mdi--heart-outline]'} />
                {t('gameList.favoritesOnly')}
              </FilterOption>
            </div>
          </FilterSection>
        ) : null}

        <FilterSection title={t('gameList.players')}>
          <div className='flex flex-wrap gap-2'>
            <FilterOption pressed={!filters.players} to={linkWith({ players: '' })}>
              {t('gameList.playersAny')}
            </FilterOption>
            {playersChoices.map((choice) => (
              <FilterOption key={choice} pressed={filters.players === choice} to={linkWith({ players: choice })}>
                {t('gameList.playersAtLeast', { count: Number(choice) })}
              </FilterOption>
            ))}
          </div>
          {/* It counts each console's controllers against the players chosen, so it waits for a choice */}
          <div className='flex flex-wrap gap-2'>
            <FilterOption
              disabled={!filters.players}
              pressed={filters.together}
              to={linkWith({ together: !filters.together })}
            >
              <span className={filters.together ? 'icon-[mdi--check]' : 'icon-[mdi--account-multiple]'} />
              {t('gameList.playersTogether')}
            </FilterOption>
          </div>
        </FilterSection>
      </div>

      <div className='mt-4 flex items-center justify-between gap-2'>
        <Button color='gray' disabled={active.length === 0} onClick={clear} type='button' variant='soft'>
          {t('gameList.clearFilters')}
        </Button>
        <Dialog.Close>
          <Button type='button'>{t('common.done')}</Button>
        </Dialog.Close>
      </div>

      <DialogCloseButton />
    </Dialog.Content>
  )
}
