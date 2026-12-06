import { DropdownMenu } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { type ThemeChoice, useThemeChoice } from '#@/pages/library/hooks/use-theme-choice.ts'

const choices: { label: string; value: ThemeChoice }[] = [
  { label: 'common.system', value: 'system' },
  { label: 'theme.light', value: 'light' },
  { label: 'theme.dark', value: 'dark' },
]

/** The theme, chosen in the menu itself: the three side by side, the menu staying open to show the change */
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
