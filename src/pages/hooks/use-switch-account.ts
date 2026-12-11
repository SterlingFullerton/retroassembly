import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { client } from '#@/api/client.ts'
import type { DeviceAccount } from '#@/api/types.ts'

/**
 * Switching the browser to another of its accounts. One that asks for its password, or that couldn't be switched to
 * straight away, is `asked`: the account for SwitchAccountDialog, with why it failed
 */
export function useSwitchAccount(redirectTo: string) {
  const { t } = useTranslation()
  const [asked, setAsked] = useState<{ account: DeviceAccount; failure?: string }>()

  async function switchTo(account: DeviceAccount) {
    if (account.locked) {
      setAsked({ account })
      return
    }
    try {
      await client.auth.switch.$post({ form: { userId: account.id } })
      location.assign(redirectTo)
    } catch (error) {
      setAsked({ account, failure: (error as { message?: string })?.message || t('error.unknown') })
    }
  }

  function close() {
    setAsked(undefined)
  }

  return { asked, close, switchTo }
}
