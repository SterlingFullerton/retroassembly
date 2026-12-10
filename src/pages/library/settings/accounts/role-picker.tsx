import { RadioCards, Text } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Role } from '#@/api/types.ts'
import { chooseOnlyWhenPressed } from '#@/pages/library/utils/spatial-navigation.ts'

// The roles, each allowed all the one before it may do and more
const roles: { label: string; value: Role }[] = [
  { label: 'auth.player', value: 'player' },
  { label: 'auth.contributor', value: 'contributor' },
  { label: 'auth.admin', value: 'admin' },
]

// What a role allows, and the roles that are allowed it, as the server decides (see usePermissions)
const permissions: { label: string; roles: Role[] }[] = [
  { label: 'auth.permissionPlay', roles: ['player', 'contributor', 'admin'] },
  { label: 'auth.permissionAddGames', roles: ['contributor', 'admin'] },
  { label: 'auth.permissionDeleteGames', roles: ['admin'] },
  { label: 'auth.permissionBioses', roles: ['admin'] },
  { label: 'auth.permissionAccounts', roles: ['admin'] },
]

/**
 * An account's role, picked from a table of what each role allows: the roles head its columns, and the chosen one's
 * column is lit
 */
export function RolePicker({
  defaultValue,
  disabled,
  name,
  onValueChange,
  value,
}: Readonly<{
  defaultValue?: Role
  disabled?: boolean
  name?: string
  onValueChange?: (role: Role) => unknown
  value?: Role
}>) {
  const { t } = useTranslation()
  // Only for lighting the column when nobody controls the pick, as in the add-account dialog
  const [picked, setPicked] = useState<Role>(defaultValue ?? 'player')
  const chosen = value ?? picked

  return (
    <div>
      <Text as='div' className='mb-2 flex items-center gap-2' size='3' weight='bold'>
        <span className='icon-[mdi--shield-account-outline]' />
        {t('auth.role')}
      </Text>
      {/* One grid: the role cards are its header row (their group adds no box of its own), and each permission a row.
          The corner says what the rows are */}
      <div className='grid grid-cols-[minmax(0,1fr)_repeat(3,auto)] items-center gap-x-1 text-sm sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(5.5rem,auto))]'>
        <span className='text-xs text-(--gray-11)'>{t('auth.roleCan')}</span>
        <RadioCards.Root
          className='contents!'
          defaultValue={defaultValue}
          disabled={disabled}
          name={name}
          onValueChange={(role) => {
            setPicked(role as Role)
            onValueChange?.(role as Role)
          }}
          size='1'
          value={value}
        >
          {roles.map(({ label, value: role }) => (
            <RadioCards.Item className='max-sm:px-2!' key={role} onFocus={chooseOnlyWhenPressed} value={role}>
              {t(label)}
            </RadioCards.Item>
          ))}
        </RadioCards.Root>
        {permissions.map(({ label, roles: allowed }) => (
          <div className='col-span-4 grid grid-cols-subgrid border-b border-(--gray-a4) last:border-b-0' key={label}>
            <span className='py-2 pr-2'>{t(label)}</span>
            {roles.map(({ value: role }) => (
              <span
                className={clsx('grid h-full place-items-center', role === chosen && 'bg-(--accent-a2)')}
                key={role}
              >
                {allowed.includes(role) ? (
                  <>
                    <span
                      aria-hidden='true'
                      className={clsx(
                        'icon-[mdi--check] size-4',
                        role === chosen ? 'text-(--accent-11)' : 'text-(--gray-11)',
                      )}
                    />
                    <span className='sr-only'>{t('auth.allowed')}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden='true' className='text-(--gray-8)'>
                      –
                    </span>
                    <span className='sr-only'>{t('auth.notAllowed')}</span>
                  </>
                )}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
