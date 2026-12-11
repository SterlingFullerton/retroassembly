import { Button, Dialog } from '@radix-ui/themes'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { DialogCloseButton } from '../dialog-close-button.tsx'
import { FacetPicker } from './facet-picker.tsx'
import { FilterOption } from './filter-option.tsx'
import { FilterSection } from './filter-section.tsx'
import { playersChoices } from './list-filters.ts'
import { useListFacets } from './use-list-facets.ts'
import { useListFilters } from './use-list-filters.ts'

/**
 * The list's filters, each under its name. On a phone it's a sheet at the bottom of the screen (see globals.css). The
 * list changes behind it with every choice, and the chips above the list say what's on once it's closed
 */
export function FiltersDialog() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { active, clearLink, filters, isFavoritesPage, linkWith, offersFacets, offersFavorite } = useListFilters()
  const { data: facets } = useListFacets({ enabled: offersFacets, favorite: isFavoritesPage })

  // Where the panel is scrolled to, when its filters don't all fit: its own scrollbar, which shows on a phone too and
  // without being scrolled first, and a lower edge that fades while there's more below. Looked at again whenever it's
  // scrolled, resized or its filters change, as choosing, searching and Show all change how long it is
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [scrolled, setScrolled] = useState({ hasMoreBelow: false, size: 1, start: 0 })
  const lookBelow = useCallback(() => {
    if (scroller) {
      const { clientHeight, scrollHeight, scrollTop } = scroller
      setScrolled({
        hasMoreBelow: scrollHeight - scrollTop - clientHeight > 4,
        size: clientHeight / scrollHeight,
        start: scrollTop / scrollHeight,
      })
    }
  }, [scroller])
  useEffect(() => {
    if (!scroller) {
      return
    }
    // It's told once as it starts watching, which is the first look
    const resized = new ResizeObserver(lookBelow)
    resized.observe(scroller)
    const changed = new MutationObserver(lookBelow)
    changed.observe(scroller, { childList: true, subtree: true })
    return () => {
      resized.disconnect()
      changed.disconnect()
    }
  }, [lookBelow, scroller])
  const scrolls = scrolled.size < 0.99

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

      <div className='filters-scroll-wrap relative flex min-h-0 flex-col'>
        <div
          className='filters-scroll flex max-h-[60vh] flex-col gap-5 overflow-y-auto p-1 pr-4'
          data-more-below={scrolled.hasMoreBelow || undefined}
          onScroll={lookBelow}
          ref={setScroller}
        >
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
            <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
              <FilterOption
                disabled={!filters.players}
                pressed={filters.together}
                to={linkWith({ together: !filters.together })}
              >
                <span className={filters.together ? 'icon-[mdi--check]' : 'icon-[mdi--account-multiple]'} />
                {t('gameList.playersTogether')}
              </FilterOption>
              <span className='text-xs text-(--gray-10)'>{t('gameList.playersTogetherHint')}</span>
            </div>
          </FilterSection>

          {offersFacets ? (
            <>
              <FilterSection title={t('common.genres')}>
                <FacetPicker
                  chosen={filters.genres}
                  linkWith={(genres) => linkWith({ genres })}
                  name={t('common.genres')}
                  testId='filter-genres'
                  unknownLabel={t('common.unknown')}
                  values={facets?.genres}
                />
              </FilterSection>
              <FilterSection title={t('common.publisher')}>
                <FacetPicker
                  chosen={filters.publishers}
                  linkWith={(publishers) => linkWith({ publishers })}
                  name={t('common.publisher')}
                  testId='filter-publishers'
                  unknownLabel={t('common.unknown')}
                  values={facets?.publishers}
                />
              </FilterSection>
            </>
          ) : null}
          <div aria-hidden className='filters-fade' />
        </div>
        {scrolls ? (
          <div aria-hidden className='filters-scrollbar' data-testid='filters-scrollbar'>
            <div style={{ height: `${scrolled.size * 100}%`, top: `${scrolled.start * 100}%` }} />
          </div>
        ) : null}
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
