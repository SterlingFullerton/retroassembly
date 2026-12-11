import { emulators } from '#@/consoles/emulators.ts'
import { consoles } from '#@/consoles/registry.ts'
import type { EmulatorDefinition } from '#@/consoles/types.ts'
import { getLinkedKind } from '#@/emulator/linked-ds/kinds.ts'

// Emulators that run on several threads (the PSP's) can only start on a page sent with cross-origin isolation headers.
// Only those consoles' pages, settings and game pages are sent with them, so the rest of the site, YouTube videos included, is unchanged.
// A page is isolated or not from when it loads, so moving between an isolated page and any other loads the new page in
// full

const threadedConsoles = new Set(
  Object.entries(consoles)
    .filter(([, { cores }]) =>
      cores.some((core) => (emulators[core] as EmulatorDefinition | undefined)?.launch?.threads),
    )
    .map(([name]) => name),
)

// Consoles whose linked games run their other consoles on threads where they can (the DS's, see
// LinkedKind.threadedFiles). Their pages are isolated too, but only where linked games are offered, and their games
// start without it: alone, and linked with every console on the page's own thread
const linkedThreadedConsoles = new Set(Object.keys(consoles).filter((name) => getLinkedKind(name)?.threadedFiles))

/** Those consoles, for the server, which sends the same pages the same headers */
export function getLinkedThreadedConsoles() {
  return [...linkedThreadedConsoles].toSorted()
}

// A console's page and its settings, where its test runs, and its games' pages
const consoleOrGamePage =
  /^\/library\/(?:platform\/(?<platform>[^/]+)(?:\/?$|\/rom\/[^/])|settings\/consoles\/(?<settings>[^/]+)\/?$)/u

function getConsoleOfPage(pathname: string) {
  const groups = consoleOrGamePage.exec(pathname)?.groups
  const platform = groups?.platform ?? groups?.settings
  return platform ? decodeURIComponent(platform) : undefined
}

/** Whether the page at `pathname` can only do its work cross-origin isolated: a threaded console's page, settings or game page */
export function needsCrossOriginIsolation(pathname: string) {
  const platform = getConsoleOfPage(pathname)
  return platform ? threadedConsoles.has(platform) : false
}

/**
 * Whether the page at `pathname` is sent with cross-origin isolation headers: one that needs them, and where linked
 * games are offered (`linkedGames`), the pages of a console whose linked games use threads
 */
export function isSentCrossOriginIsolated(pathname: string, linkedGames: boolean) {
  const platform = getConsoleOfPage(pathname)
  return platform ? threadedConsoles.has(platform) || (linkedGames && linkedThreadedConsoles.has(platform)) : false
}

/** The headers that isolate a page: the strict kind, the only kind every browser supports, Safari included */
export const crossOriginIsolationHeaders = {
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Opener-Policy': 'same-origin',
} as const
