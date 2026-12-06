import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { getLinkedKind } from '#@/emulator/linked-ds/kinds.ts'
import { getConsoleOrigins, getLinkedCount } from '#@/emulator/linked-ds/origins.ts'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'

/** The origins linked DS consoles after the host's run on: the server's, or the dev server's own (see origins.ts) */
export function useConsoleOrigins() {
  const { consoleOrigins } = useGlobalLoaderData()
  const configured = (consoleOrigins ?? []).join(' ')
  return useMemo(
    () =>
      typeof location === 'undefined'
        ? []
        : getConsoleOrigins({
            configured: configured ? configured.split(' ') : [],
            dev: import.meta.env.DEV,
            location,
          }),
    [configured],
  )
}

/**
 * A linked game to start on the game's page, of a console whose games can be (see kinds.ts): how many consoles, the host's among them, the origins the others run
 * on, and whether friends join it through Play together. Play with friends asks for one (`withFriends`); on the dev
 * server `?linked=2` to `4` starts one with every console running and no one invited, for trying it alone
 */
export function useLinkedPlan(platform: string, withFriends: boolean) {
  const [searchParams] = useSearchParams()
  const origins = useConsoleOrigins()
  const asked = import.meta.env.DEV ? searchParams.get('linked') : null
  return useMemo(() => {
    const kind = getLinkedKind(platform)
    if (!kind || origins.length === 0) {
      return
    }
    if (withFriends) {
      return { count: Math.min(kind.maxConsoles, origins.length + 1), friends: true, kind, origins }
    }
    const count = getLinkedCount(asked, Math.min(origins.length, kind.maxConsoles - 1))
    return count ? { count, friends: false, kind, origins } : undefined
  }, [asked, origins, platform, withFriends])
}
