import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'

/** The accounts signed in on this browser, the one in use first; none while `enabled` is false */
export function useDeviceAccounts(enabled = true) {
  return useSWR(enabled ? { endpoint: 'auth/accounts', method: 'get' } : null, () =>
    parseResponse(client.auth.accounts.$get()),
  )
}
