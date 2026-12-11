import { AlertDialog, Button } from '@radix-ui/themes'
import { type SubmitEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { client } from '#@/api/client.ts'
import { defaultRedirectTo } from '#@/constants/auth.ts'
import { LoginFormFields } from '#@/pages/login/components/log-in-form-fields.tsx'

/** Signs in to one more account on this browser: it becomes the one in use, and the one that was stays signed in */
export function AddAccountDialog({
  onCloseAutoFocus,
  onOpenChange,
  open,
}: Readonly<
  Pick<AlertDialog.ContentProps, 'onCloseAutoFocus'> & { onOpenChange: (open: boolean) => void; open: boolean }
>) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const formData = new FormData(form)
    setBusy(true)
    setError(undefined)
    try {
      await client.auth.login.$post({
        form: {
          add: 'true',
          password: formData.get('password')?.toString() ?? '',
          username: formData.get('username')?.toString() ?? '',
        },
      })
      location.assign(defaultRedirectTo)
    } catch (error) {
      setError((error as { message?: string })?.message || t('error.unknown'))
      setBusy(false)
      form.querySelector('input')?.select()
    }
  }

  return (
    <AlertDialog.Root
      onOpenChange={(next) => {
        if (!busy) {
          setError(undefined)
          onOpenChange(next)
        }
      }}
      open={open}
    >
      <AlertDialog.Content maxWidth='420px' onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialog.Title className='flex items-center gap-2'>
          <span className='icon-[mdi--account-plus]' />
          {t('auth.addAnotherAccount')}
        </AlertDialog.Title>
        <AlertDialog.Description>{t('auth.addAnotherAccountHint')}</AlertDialog.Description>
        <form className='mt-4 flex flex-col gap-4' onSubmit={handleSubmit}>
          <LoginFormFields />
          {error ? (
            <p className='flex items-center gap-2 text-sm text-(--red-11)' role='alert'>
              <span className='icon-[mdi--alert-circle-outline] shrink-0' />
              {error}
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
              <span className='icon-[mdi--account-check]' />
              {t('auth.login')}
            </Button>
          </div>
        </form>
      </AlertDialog.Content>
    </AlertDialog.Root>
  )
}
