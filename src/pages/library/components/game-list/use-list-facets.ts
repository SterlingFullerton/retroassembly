import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import { usePlatform } from '../../hooks/use-platform.ts'

const { $get } = client.roms.facets

/**
 * The genres and publishers of the list's games, to filter it by: a console's on its page, the favorites' on theirs,
 * otherwise every game's. They're the list's before any filter, so choosing one leaves the others to choose
 */
export function useListFacets({ enabled, favorite }: Readonly<{ enabled: boolean; favorite: boolean }>) {
  const platform = usePlatform()?.name
  const query = { ...(favorite ? { favorite: '1' } : {}), ...(platform ? { platform } : {}) }
  return useSWR(enabled ? { endpoint: 'roms/facets', query } : null, ({ query }) => parseResponse($get({ query })), {
    keepPreviousData: true,
    revalidateOnFocus: false,
  })
}
