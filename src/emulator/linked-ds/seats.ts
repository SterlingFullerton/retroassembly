// Which console of a linked DS game a friend joining gets: the first one after the host's that's neither playing nor
// closed. Console 0 is the host's own; a friend on console `id` is shown in seat `id + 1`, as Play together numbers
// its players

/** The console for the next friend, among `count` consoles in all, or none when every one is taken or closed */
export function pickConsole({
  closed,
  count,
  inUse,
}: {
  /** Consoles whose seats the host closed */
  closed: ReadonlySet<number>
  count: number
  /** Consoles running for a friend, or waiting for one invited */
  inUse: ReadonlySet<number>
}) {
  for (let id = 1; id < count; id += 1) {
    if (!inUse.has(id) && !closed.has(id)) {
      return id
    }
  }
}
