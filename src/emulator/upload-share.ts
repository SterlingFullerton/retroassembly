// How the host's upload is shared between its guests' pictures, when one is starved of it by another's.
//
// Each guest has a connection of their own, and each connection's browser estimates on its own what it can send. Over
// a host's upload too slow for them all, one estimate took the line and the other was starved: 80 to 220 kbit/s, a few
// frames a second and 10 freezes in 30 seconds, while the first sent at 2.8 Mbit/s of a 3 Mbit/s line. No packets were
// lost and the delay didn't grow, so neither connection could tell; the one sign is how far apart the two are. With the
// pictures capped at 1.2 Mbit/s each, the same line had 0 and 4 freezes.
//
// A guest's picture can be far below another's for reasons of its own, though: Firefox, once it's made a picture
// small, sends it at 500 kbit/s at most however much the network carries, and a guest's own network can be the slow
// one. Capping the others then takes from them and gives the guest nothing. So a cap is tried, and kept only if the
// starved picture grows into the room it makes; if not, it's tried lower once, then taken off, and the next try waits
// twice as long.
//
// A cap kept is raised a step at a time while every picture is sent at it, in case the line can carry more, and put
// back down if that starves one again. Taken off instead, the two pictures fought for the line as at first, a few
// dozen frames a second for 10 seconds or more each time.

/** An estimate under this, while another's is far above it, is starved (see choosePicture: it's kept smooth under it) */
const starvedUnder = 1_200_000
/** How far below another's an estimate is starved: under this share of it */
const farBelow = 0.4
/** Checks running, a second apart, an estimate is starved before the others are capped */
const starvedFor = 3
/**
 * The share of what they're all sent together each picture is first capped at, over how many there are. All of it was
 * too much: the estimates came to 4.1 Mbit/s over a 3 Mbit/s line as the caps were made, and the starved picture didn't
 * grow at 1.5 Mbit/s each. And how much lower the second try is, if the first didn't help
 */
const firstShare = 0.85
const lowerShare = 0.7
/**
 * Checks a cap is tried for, at most, before it's known whether the starved picture grew into it. The browser's
 * estimate grows by a twelfth or so a second: from 284 to 556 kbit/s in 8 seconds, short of half of a 1.2 Mbit/s cap
 */
const triedFor = 15
/** The share of the cap the starved picture has to grow to for the cap to have helped */
const helpedAt = 0.5
/** Checks before the first try after one that didn't help, twice as many after each, up to the most */
const firstWait = 30
const mostWait = 640
/** A picture under this share of its cap, while it's kept, is squeezed again; twice running, it's put back down */
const squeezedUnder = 0.5
const squeezedFor = 2
/**
 * Checks between raising a cap kept, while every picture is sent at this share of it or more, and by how much. Twice as
 * many after a raise that had to be put back, within backWithin checks of it
 */
const firstRaise = 20
const mostRaise = 320
const raisedAt = 0.9
const raisedBy = 1.2
const backWithin = 10
/** How much a cap kept is lowered when a picture's squeezed with no raise to put back */
const loweredBy = 0.8
/** A cap raised to this is taken off: each picture then has all it can use */
const liftedAt = 4_000_000
/** The least each picture is capped at: under it, no picture's worth having */
const leastShare = 600_000

/**
 * Says, once a second, what each guest's picture is capped at, from each connection's estimate of what it can send
 * (`targets`, in bits a second, of the guests whose connections have one). A guest with no cap given is sent at what
 * their connection estimates. Caps are given only while one guest's picture is starved of the host's upload by
 * another's (see above): each picture then gets an equal share of what they're all sent together
 */
export function shareUpload<Guest>() {
  let phase: 'free' | 'trying' | 'held' = 'free'
  let caps = new Map<Guest, number>()
  let starved: Guest | undefined
  let starvedRun = 0
  let squeezedRun = 0
  let checks = 0
  // When the phase began, or the cap last changed while it's kept
  let since = 0
  let lowered = false
  let wait = 0
  let raiseEvery = firstRaise
  let raisedFrom: number | undefined
  let raisedWhen = 0
  let share = 0
  let guests = 0

  function free() {
    phase = 'free'
    caps = new Map()
    since = checks
  }
  function capAt(next: number, targets: ReadonlyMap<Guest, number>) {
    share = Math.max(leastShare, next)
    since = checks
    // Every picture, the starved one too: capped only, the strong one let it grow, and the starved one, grown, took the
    // line from it in its turn
    caps = new Map([...targets.keys()].map((guest) => [guest, share]))
  }
  function keep(targets: ReadonlyMap<Guest, number>, weakestTarget: number) {
    squeezedRun = weakestTarget < share * squeezedUnder ? squeezedRun + 1 : 0
    const sinceRaise = raisedFrom === undefined ? Infinity : checks - raisedWhen
    if (squeezedRun >= squeezedFor && raisedFrom !== undefined && sinceRaise <= backWithin) {
      // The line can't carry the raise
      capAt(raisedFrom, targets)
      raiseEvery = Math.min(mostRaise, raiseEvery * 2)
      raisedFrom = undefined
      squeezedRun = 0
    } else if (squeezedRun >= starvedFor) {
      // The line's carrying less than it was
      capAt(share * loweredBy, targets)
      raisedFrom = undefined
      squeezedRun = 0
    } else if (checks - since >= raiseEvery && [...targets.values()].every((target) => target >= share * raisedAt)) {
      raisedFrom = share
      raisedWhen = checks
      if (share * raisedBy >= liftedAt) {
        free()
      } else {
        capAt(share * raisedBy, targets)
      }
    }
  }

  return (targets: ReadonlyMap<Guest, number>): ReadonlyMap<Guest, number> => {
    checks += 1
    // Another guest joining or one leaving changes what each should have: it's all seen afresh
    if (targets.size !== guests || (starved !== undefined && phase !== 'free' && !targets.has(starved))) {
      guests = targets.size
      starvedRun = 0
      if (phase !== 'free') {
        free()
      }
    }
    if (targets.size < 2) {
      return caps
    }
    const sorted = [...targets].toSorted(([, one], [, other]) => one - other)
    const [weakest, weakestTarget] = sorted[0]
    const strongestTarget = sorted.at(-1)?.[1] ?? 0
    if (phase === 'trying' && starved !== undefined) {
      if ((targets.get(starved) ?? 0) >= share * helpedAt) {
        phase = 'held'
        since = checks
        wait = 0
        squeezedRun = 0
        raisedFrom = undefined
      } else if (checks - since >= triedFor && !lowered) {
        lowered = true
        capAt(share * lowerShare, targets)
      } else if (checks - since >= triedFor) {
        // It didn't grow into the room: it's held back by something of its own
        wait = Math.min(mostWait, Math.max(firstWait, wait * 2))
        free()
      }
      return caps
    }
    if (phase === 'held') {
      keep(targets, weakestTarget)
      return caps
    }
    const isStarved = weakestTarget < starvedUnder && weakestTarget < strongestTarget * farBelow
    if (!isStarved) {
      starvedRun = 0
    } else if (weakest === starved) {
      starvedRun += 1
    } else {
      starvedRun = 1
    }
    starved = isStarved ? weakest : undefined
    if (starvedRun < starvedFor || checks - since < wait) {
      return caps
    }
    let total = 0
    for (const target of targets.values()) {
      total += target
    }
    capAt((total / targets.size) * firstShare, targets)
    phase = 'trying'
    lowered = false
    starvedRun = 0
    return caps
  }
}
