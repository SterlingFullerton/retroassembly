import { Flex, Text } from '@radix-ui/themes'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** What deleting an account takes with it, said above the button that does it */
const deletionTakes = [
  'auth.deletesSaveStates',
  'auth.deletesGameSaves',
  'auth.deletesFavoritesAndHistory',
  'auth.deletesSettings',
] as const

/**
 * Where an account is deleted: set apart at the end of its settings, under its own heading and inside a red border,
 * with what the deletion takes listed above the button, which is given
 */
export function DangerZone({ children }: Readonly<{ children: ReactNode }>) {
  const { t } = useTranslation()

  return (
    <div className='mt-6 flex flex-col gap-2 lg:max-w-xl' data-testid='danger-zone'>
      <Flex align='center' className='text-(--red-11)' gap='2'>
        <span className='icon-[mdi--alert-outline]' />
        <Text size='3' weight='bold'>
          {t('accounts.dangerZone')}
        </Text>
      </Flex>
      <div className='flex flex-col gap-3 rounded-(--radius-3) border border-(--red-a6) p-4'>
        <ul className='flex flex-col gap-1 text-sm'>
          {deletionTakes.map((key) => (
            <li className='flex items-center gap-2' key={key}>
              <span className='icon-[mdi--close] shrink-0 text-(--red-11)' />
              {t(key)}
            </li>
          ))}
          <li className='flex items-center gap-2 text-(--gray-11)'>
            <span className='icon-[mdi--check] shrink-0' />
            {t('auth.deletesKeepsLibrary')}
          </li>
        </ul>
        {children}
      </div>
    </div>
  )
}
