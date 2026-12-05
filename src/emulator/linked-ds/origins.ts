// Where the consoles of a linked DS game after the host's own run: each in a frame on an origin of its own, so the
// browser gives it a process of its own and the consoles don't slow each other (see
// server/internal/web/console_frame.go)

/** The most consoles a linked game has, the host's among them */
export const maxLinkedConsoles = 4

/**
 * The origins for the consoles after the host's: those the server lists (CONSOLE_ORIGINS), or, on the dev server, one
 * name under localhost each by its port (c1.localhost:8010 and on), which browsers count as sites of their own. None
 * where neither is so, and then linked games aren't offered
 */
export function getConsoleOrigins({
  configured,
  dev,
  location,
}: {
  configured: readonly string[]
  dev: boolean
  location: { port: string; protocol: string }
}) {
  if (configured.length > 0) {
    return [...configured]
  }
  if (!dev) {
    return []
  }
  const port = location.port ? `:${location.port}` : ''
  return Array.from(
    { length: maxLinkedConsoles - 1 },
    (_, index) => `${location.protocol}//c${index + 1}.localhost${port}`,
  )
}

/**
 * How many consoles a linked game was asked for (`?linked=` on the game's page, 2 to 4), as many as there are origins
 * for, or none when it wasn't asked for or can't be
 */
export function getLinkedCount(value: null | string, origins: number) {
  const count = Math.trunc(Number(value))
  if (!value || !Number.isFinite(count) || count < 2) {
    return
  }
  const most = Math.min(maxLinkedConsoles, origins + 1)
  return most >= 2 ? Math.min(count, most) : undefined
}

/**
 * Whether this device can host a linked game, running every console: a computer, as the browser says (not a phone or
 * tablet, with a mouse or trackpad) with processors enough for a console each
 */
export function canHostLinked({
  finePointer,
  mobile,
  processors,
}: {
  /** Whether the main pointer is a mouse or trackpad, not a finger */
  finePointer: boolean
  /** Whether the browser says it's a phone or tablet */
  mobile: boolean
  /** How many processors the browser says the device has (navigator.hardwareConcurrency) */
  processors: number
}) {
  return !mobile && finePointer && processors >= maxLinkedConsoles
}
