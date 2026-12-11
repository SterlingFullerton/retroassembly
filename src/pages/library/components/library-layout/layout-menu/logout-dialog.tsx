import { AlertDialog, Button } from '@radix-ui/themes'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { client } from '#@/api/client.ts'
import { metadata } from '#@/constants/metadata.ts'
import { useDeviceAccounts } from '#@/pages/hooks/use-device-accounts.ts'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'

function handleClickLogout() {
  location.assign('/logout')
}

export function LogoutDialog({
  onCloseAutoFocus,
  ...props
}: Readonly<AlertDialog.RootProps & Pick<AlertDialog.ContentProps, 'onCloseAutoFocus'>>) {
  const { t } = useTranslation()
  const { authMode } = useGlobalLoaderData()
  // With other accounts signed in on this browser, logging out leaves them, unless all are logged out together
  const { data: accounts = [] } = useDeviceAccounts(authMode === 'local' && Boolean(props.open))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function handleClickLogoutAll() {
    setBusy(true)
    setError(undefined)
    try {
      await client.auth.accounts.$delete()
      location.assign('/logout')
    } catch (error) {
      setError((error as { message?: string })?.message || t('error.unknown'))
      setBusy(false)
    }
  }

  return (
    <AlertDialog.Root {...props}>
      <AlertDialog.Content onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialog.Title className='flex items-center gap-2'>
          <span className='icon-[mdi--hand-wave]' />
          {t('dialog.logoutConfirmTitle', { title: metadata.title })}
        </AlertDialog.Title>

        <AlertDialog.Description>{t('auth.canAlwaysLogBackIn')}</AlertDialog.Description>

        {error ? (
          <p className='mt-4 flex items-center gap-2 text-sm text-(--red-11)' role='alert'>
            <span className='icon-[mdi--alert-circle-outline] shrink-0' />
            {error}
          </p>
        ) : null}

        <div className='mt-4 flex flex-wrap justify-end gap-4'>
          <AlertDialog.Cancel>
            <Button disabled={busy}>
              <span className='icon-[mdi--close]' />
              {t('common.cancel')}
            </Button>
          </AlertDialog.Cancel>
          {accounts.length > 1 ? (
            <Button loading={busy} onClick={handleClickLogoutAll} variant='soft'>
              <span className='icon-[mdi--logout-variant]' />
              {t('auth.logoutAll')}
            </Button>
          ) : null}
          <Button disabled={busy} onClick={handleClickLogout} variant='soft'>
            <span className='icon-[mdi--logout]' />
            {t('auth.logout')}
          </Button>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Root>
  )
}
