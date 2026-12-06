import { DropdownMenu } from '@radix-ui/themes'
import { clsx } from 'clsx'
import type { FocusEvent, KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { type ThemeChoice, useThemeChoice } from '#@/pages/library/hooks/use-theme-choice.ts'

const choices: { label: string; value: ThemeChoice }[] = [
  { label: 'common.system', value: 'system' },
  { label: 'theme.light', value: 'light' },
  { label: 'theme.dark', value: 'dark' },
]

const itemSelector = '[role^="menuitem"]:not([data-disabled])'

function focusOf(element: Element | null | undefined) {
  if (element instanceof HTMLElement) {
    element.focus()
  }
}

function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  const item = event.currentTarget
  const group = item.parentElement
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    // Not the menu's own Left and Right, which close and open submenus
    event.preventDefault()
    event.stopPropagation()
    focusOf(event.key === 'ArrowLeft' ? item.previousElementSibling : item.nextElementSibling)
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const items = [...(item.closest('[role="menu"]')?.querySelectorAll(itemSelector) ?? [])]
    const outside = items.filter((each) => !group?.contains(each))
    // The item of the menu just above the three, or just below
    const next =
      event.key === 'ArrowUp'
        ? outside.findLast((each) => each.compareDocumentPosition(item) === Node.DOCUMENT_POSITION_FOLLOWING)
        : outside.find((each) => each.compareDocumentPosition(item) === Node.DOCUMENT_POSITION_PRECEDING)
    if (next) {
      event.preventDefault()
      event.stopPropagation()
      focusOf(next)
    }
  }
}

// Come to with the keyboard from outside the three, the theme in use is the one to land on
function handleFocus(event: FocusEvent<HTMLDivElement>) {
  const item = event.currentTarget
  const group = item.parentElement
  const from = event.relatedTarget
  if (!group || (from instanceof Node && group.contains(from)) || !item.matches(':focus-visible')) {
    return
  }
  const current = group.querySelector('[aria-checked="true"]')
  if (current && current !== item) {
    focusOf(current)
  }
}

/**
 * The theme, chosen in the menu itself: the three side by side, the menu staying open to show the change. They're one
 * stop for Up and Down, which come to the theme in use and leave for the items above and below; Left and Right move
 * between the three
 */
export function ThemeMenuItem() {
  const { chooseTheme, theme } = useThemeChoice()
  const { t } = useTranslation()

  return (
    <>
      <DropdownMenu.Label>{t('settings.theme')}</DropdownMenu.Label>
      <DropdownMenu.RadioGroup className='mx-3 mb-1 flex gap-1 rounded bg-(--gray-a3) p-1' value={theme}>
        {choices.map(({ label, value }) => (
          <DropdownMenu.Item
            aria-checked={theme === value}
            className={clsx('h-7! flex-1 justify-center! px-2!', {
              'bg-(--gray-a5) font-semibold': theme === value,
            })}
            key={value}
            onFocus={handleFocus}
            onKeyDown={handleKeyDown}
            onSelect={(event) => {
              event.preventDefault()
              chooseTheme(value)
            }}
            role='menuitemradio'
          >
            {t(label)}
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.RadioGroup>
    </>
  )
}
