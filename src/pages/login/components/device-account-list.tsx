import { useTranslation } from 'react-i18next'
import { SwitchAccountDialog } from '#@/pages/components/switch-account-dialog.tsx'
import { useDeviceAccounts } from '#@/pages/hooks/use-device-accounts.ts'
import { useSwitchAccount } from '#@/pages/hooks/use-switch-account.ts'
import { UserAvatar } from '#@/pages/library/components/user-avatar.tsx'

/**
 * The accounts still signed in on this browser after the one in use logged out, above the login form: each goes
 * straight back in, or asks for its password first when it wants that
 */
export function DeviceAccountList({ redirectTo }: Readonly<{ redirectTo: string }>) {
  const { t } = useTranslation()
  const { data: accounts = [] } = useDeviceAccounts()
  const { asked, close, switchTo } = useSwitchAccount(redirectTo)
  if (accounts.length === 0) {
    return null
  }

  return (
    <div className='mb-6 border-b border-b-(--gray-6) pb-6'>
      <div className='mb-2 font-medium'>{t('auth.continueAs')}</div>
      <ul className='flex flex-col gap-2'>
        {accounts.map((account) => (
          <li key={account.id}>
            <button
              aria-label={t('auth.switchTo', { username: account.username })}
              className='flex w-full items-center gap-3 rounded-lg bg-(--gray-a3) px-3 py-2 text-left transition-colors hover:bg-(--gray-a4)'
              onClick={() => switchTo(account)}
              type='button'
            >
              <UserAvatar
                className='size-8 bg-(--accent-9) text-sm text-white'
                fileId={account.avatarFileId}
                name={account.username}
              />
              <span className='min-w-0 flex-1 truncate font-medium'>{account.username}</span>
              {account.locked ? (
                <span className='icon-[mdi--lock] size-4 shrink-0 opacity-70' title={t('auth.passwordProtected')} />
              ) : (
                <span className='icon-[mdi--chevron-right] size-5 shrink-0 opacity-70' />
              )}
            </button>
          </li>
        ))}
      </ul>
      <SwitchAccountDialog account={asked?.account} failure={asked?.failure} onClose={close} redirectTo={redirectTo} />
    </div>
  )
}
