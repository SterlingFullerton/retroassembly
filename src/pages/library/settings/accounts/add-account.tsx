import { Button } from '@radix-ui/themes'
import { atom, useSetAtom } from 'jotai'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { CreateUserDialog } from './create-user-dialog.tsx'

/** The account chosen in the accounts table, so one just added here is chosen there */
export const chosenAccountAtom = atom<null | string>(null)
/** On a phone, whether the chosen account is shown instead of the table */
export const phoneShowsAccountAtom = atom(false)

/** The Accounts page's button beside its title: adds an account, then shows it */
export function AddAccount() {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const [open, setOpen] = useState(false)
  const setChosen = useSetAtom(chosenAccountAtom)
  const setPhoneShowsAccount = useSetAtom(phoneShowsAccountAtom)

  return (
    <>
      <Button onClick={() => setOpen(true)} type='button' variant='soft'>
        <span className='icon-[mdi--account-plus]' />
        {t('auth.addUser')}
      </Button>
      <CreateUserDialog
        onOpenChange={setOpen}
        onSuccess={async (newUserId) => {
          await mutate({ endpoint: 'users', method: 'get' })
          if (newUserId) {
            setChosen(newUserId)
            setPhoneShowsAccount(true)
          }
        }}
        open={open}
      />
    </>
  )
}
