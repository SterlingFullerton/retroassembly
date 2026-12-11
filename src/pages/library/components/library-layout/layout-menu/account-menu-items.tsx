import { DropdownMenu } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import type { DeviceAccount } from '#@/api/types.ts'
import { maxDeviceAccounts } from '#@/constants/auth.ts'
import { useDeviceAccounts } from '#@/pages/hooks/use-device-accounts.ts'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { UserAvatar } from '#@/pages/library/components/user-avatar.tsx'

/**
 * The account menu's rows for the other accounts signed in on this browser, each switching to its account, and for
 * signing in to one more. With only the account in use there are no rows, and the menu is as it ever was: the first
 * other account is added in the settings. With an identity provider there's one account a browser, and no rows
 */
export function AccountMenuItems({
  onAdd,
  onSwitch,
}: Readonly<{ onAdd: () => void; onSwitch: (account: DeviceAccount) => void }>) {
  const { t } = useTranslation()
  const { authMode } = useGlobalLoaderData()
  const { data: accounts = [] } = useDeviceAccounts(authMode === 'local')
  const others = accounts.filter(({ current }) => !current)
  if (authMode !== 'local' || others.length === 0) {
    return null
  }

  return (
    <>
      {others.map((account) => (
        <DropdownMenu.Item
          aria-label={t('auth.switchTo', { username: account.username })}
          className='h-auto! gap-3! py-1.5!'
          key={account.id}
          onClick={() => onSwitch(account)}
        >
          <UserAvatar className='size-6 bg-(--gray-a5) text-xs' fileId={account.avatarFileId} name={account.username} />
          <span className='max-w-48 min-w-0 flex-1 truncate'>{account.username}</span>
          {account.locked ? (
            <span className='icon-[mdi--lock] size-4 opacity-70' title={t('auth.passwordProtected')} />
          ) : null}
        </DropdownMenu.Item>
      ))}
      {accounts.length < maxDeviceAccounts ? (
        <DropdownMenu.Item onClick={onAdd}>
          <span className='icon-[mdi--account-plus]' />
          {t('auth.addAnotherAccount')}
        </DropdownMenu.Item>
      ) : null}
      <DropdownMenu.Separator />
    </>
  )
}
