import { AlertDialog, Button } from '@radix-ui/themes'
import { type SubmitEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { client } from '#@/api/client.ts'
import type { DeviceAccount } from '#@/api/types.ts'
import { AccountFormField } from '#@/pages/components/account-form-field.tsx'

interface SwitchAccountDialogProps extends Pick<AlertDialog.ContentProps, 'onCloseAutoFocus'> {
  /** The account to switch to, or nothing while the dialog is closed */
  account: DeviceAccount | undefined
  /** Why switching without the dialog failed, said when it opens */
  failure?: string
  onClose: () => void
  /** Where the browser goes once it has switched */
  redirectTo: string
}

/** Asks for the password of an account that wants it before the browser switches to it */
export function SwitchAccountDialog({
  account,
  failure,
  onClose,
  onCloseAutoFocus,
  redirectTo,
}: Readonly<SwitchAccountDialogProps>) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account) {
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const password = new FormData(event.currentTarget).get('password')?.toString() ?? ''
      await client.auth.switch.$post({ form: { password, userId: account.id } })
      location.assign(redirectTo)
    } catch (error) {
      setError((error as { message?: string })?.message || t('error.unknown'))
      setBusy(false)
    }
  }

  const shownError = error ?? failure
  return (
    <AlertDialog.Root
      onOpenChange={(open) => {
        if (!open && !busy) {
          setError(undefined)
          onClose()
        }
      }}
      open={Boolean(account)}
    >
      <AlertDialog.Content maxWidth='420px' onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialog.Title className='flex items-center gap-2'>
          <span className='icon-[mdi--account-switch]' />
          {t('auth.switchTo', { username: account?.username })}
        </AlertDialog.Title>
        <AlertDialog.Description>{t('auth.switchPasswordNeeded')}</AlertDialog.Description>
        <form className='mt-4 flex flex-col gap-4' onSubmit={handleSubmit}>
          <AccountFormField
            autoComplete='current-password'
            autoFocus
            iconClass='icon-[mdi--password]'
            label={t('auth.password')}
            name='password'
            size='2'
            type='password'
          />
          {shownError ? (
            <p className='flex items-center gap-2 text-sm text-(--red-11)' role='alert'>
              <span className='icon-[mdi--alert-circle-outline] shrink-0' />
              {shownError}
            </p>
          ) : null}
          <div className='flex justify-end gap-3'>
            <AlertDialog.Cancel>
              <Button disabled={busy} type='button' variant='soft'>
                <span className='icon-[mdi--close]' />
                {t('common.cancel')}
              </Button>
            </AlertDialog.Cancel>
            <Button loading={busy} type='submit'>
              <span className='icon-[mdi--account-switch]' />
              {t('auth.switch')}
            </Button>
          </div>
        </form>
      </AlertDialog.Content>
    </AlertDialog.Root>
  )
}
