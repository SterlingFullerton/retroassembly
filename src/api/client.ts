import { attemptAsync, isBrowser } from 'es-toolkit'
import { createClient } from './request.ts'
import type { ApiRoutes } from './routes-types.ts'

const baseUrl = isBrowser() ? location.origin : 'http://localhost'

// The account the page was loaded for. Every request names it, and the server refuses one once the browser has
// switched to another account in another tab: a save from a game still running here isn't taken into that account
let account: string | undefined

/** Says which account the page was loaded for. Only the first one counts: a page is one account's until it reloads */
export function setClientAccount(id: string | undefined) {
  account ??= id
}

/** The API, whose failures are thrown as what the server answered: its JSON, or the answer itself */
export const client = createClient<ApiRoutes>(`${baseUrl}/api/v1`, async (input, init) => {
  const headers = new Headers(init?.headers)
  if (account) {
    headers.set('X-Account', account)
  }
  const response = await fetch(input, { ...init, headers })
  if (response.ok) {
    return response
  }
  const [, json] = await attemptAsync(() => response.json())
  throw json ?? response
})
export type { InferRequestType, InferResponseType } from './request.ts'
export { parseResponse } from './request.ts'
