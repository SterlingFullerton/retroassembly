import { Button, Flex, Switch, Text } from '@radix-ui/themes'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { client } from '#@/api/client.ts'
import type { DeviceAccount } from '#@/api/types.ts'
import { maxDeviceAccounts } from '#@/constants/auth.ts'
import { useDeviceAccounts } from '#@/pages/hooks/use-device-accounts.ts'
import { AddAccountDialog } from '#@/pages/library/components/library-layout/layout-menu/add-account-dialog.tsx'
import { UserAvatar } from '#@/pages/library/components/user-avatar.tsx'

/**
 * Switching accounts on this browser, as the signed-in user sets it: whether switching to their account asks for its
 * password, the other accounts signed in here, each of which can be logged out, and signing in to one more
 */
export function DeviceAccounts() {
  const { t } = useTranslation()
  const { data: accounts, mutate } = useDeviceAccounts()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [adding, setAdding] = useState(false)

  async function change(what: string, request: () => Promise<unknown>) {
    setBusy(what)
    setError(undefined)
    try {
      await request()
    } catch (error) {
      setError((error as { message?: string })?.message || t('error.unknown'))
    } finally {
      await mutate()
      setBusy(undefined)
    }
  }

  async function handleLockChange(locked: boolean) {
    await change('lock', () => client.auth.switch_lock.$put({ form: { locked: String(locked) } }))
  }

  async function handleLogOut(account: DeviceAccount) {
    await change(account.id, () => client.auth.accounts[':id'].$delete({ param: { id: account.id } }))
  }

  if (!accounts) {
    return null
  }
  const own = accounts.find(({ current }) => current)
  const others = accounts.filter(({ current }) => !current)
  return (
    <div className='flex flex-col gap-2 lg:max-w-xl'>
      <Flex align='center' className='pt-4' gap='2'>
        <span className='icon-[mdi--account-switch]' />
        <Text size='3' weight='bold'>
          {t('auth.deviceAccounts')}
        </Text>
      </Flex>
      {own ? (
        <Text as='label' className='flex items-start gap-3' size='2'>
          <Switch
            checked={own.locked}
            className='mt-0.5 shrink-0'
            disabled={busy === 'lock'}
            onCheckedChange={handleLockChange}
          />
          <span className='flex min-w-0 flex-col'>
            {t('auth.switchLock')}
            <span className='text-xs opacity-70'>{t('auth.switchLockHint')}</span>
          </span>
        </Text>
      ) : null}
      {others.length > 0 ? (
        <ul className='mt-1 flex flex-col gap-2'>
          {others.map((account) => (
            <li className='flex items-center gap-3 text-sm' key={account.id}>
              <UserAvatar
                className='size-6 bg-(--accent-9) text-xs text-white'
                fileId={account.avatarFileId}
                name={account.username}
              />
              <span className='min-w-0 flex-1 truncate'>{account.username}</span>
              {account.locked ? (
                <span className='icon-[mdi--lock] size-4 shrink-0 opacity-70' title={t('auth.passwordProtected')} />
              ) : null}
              <Button
                aria-label={t('auth.logoutUser', { username: account.username })}
                loading={busy === account.id}
                onClick={() => handleLogOut(account)}
                size='1'
                type='button'
                variant='soft'
              >
                <span className='icon-[mdi--logout]' />
                {t('auth.logout')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {accounts.length < maxDeviceAccounts ? (
        <div className='mt-1'>
          <Button onClick={() => setAdding(true)} type='button' variant='soft'>
            <span className='icon-[mdi--account-plus]' />
            {t('auth.addAnotherAccount')}
          </Button>
        </div>
      ) : null}
      <AddAccountDialog onOpenChange={setAdding} open={adding} />
      {error ? (
        <Text as='p' color='red' role='alert' size='2'>
          {error}
        </Text>
      ) : null}
    </div>
  )
}
