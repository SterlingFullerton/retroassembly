import { delay } from 'es-toolkit'
import { announcePause, getSharing } from './play-together-session.ts'

// Pausing a shared game for everyone, and the countdown before it runs again. The host's game decides: their menu
// opening pauses it, as a guest asking can (see subscribeAsks), and any resume, theirs or a guest's, counts down on
// every screen before it runs. Guests are told each step (see announcePause); the host sees the count here

let seconds: number | undefined
// Who paused it, when it was a guest: the host's menu says so
let pausedBy: string | undefined
let counting = 0
const listeners = new Set<() => void>()

function setSeconds(next: number | undefined) {
  seconds = next
  for (const listener of listeners) {
    listener()
  }
}

/** The seconds left before the game runs again, while a countdown shows */
export function getCountdown() {
  return seconds
}

/** The guest who paused the game, while it's paused by one */
export function getPausedBy() {
  return pausedBy
}

/** Calls `listener` as the countdown or who paused changes, until the function it returns is called */
export function subscribeCountdown(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function sharedWithGuests() {
  const sharing = getSharing()
  return sharing.stage === 'sharing' && sharing.guests.length > 0
}

/**
 * Tells everyone in the game it's paused, and by whom (none for the host). With no one joined yet it's still noted, for
 * whoever joins while it's paused
 */
export function pauseTogether(by?: string) {
  cancelCountdown()
  pausedBy = by
  setSeconds(undefined)
  if (getSharing().stage === 'sharing') {
    announcePause({ by, state: 'paused' })
  }
}

/** Stops a countdown under way, as when someone pauses again before it's over */
export function cancelCountdown() {
  counting += 1
  if (seconds !== undefined) {
    setSeconds(undefined)
  }
}

/**
 * Runs the game again with `resume`, after counting `countdown` seconds down on every screen when others are playing.
 * False when it was paused again before the count was over, and so left paused
 */
export async function resumeTogether(resume: () => void, countdown: number) {
  cancelCountdown()
  const mine = counting
  if (sharedWithGuests() && countdown > 0) {
    for (let left = countdown; left > 0; left -= 1) {
      announcePause({ seconds: left, state: 'resuming' })
      setSeconds(left)
      await delay(1000)
      if (mine !== counting) {
        return false
      }
    }
    setSeconds(undefined)
  }
  pausedBy = undefined
  setSeconds(undefined)
  resume()
  if (getSharing().stage === 'sharing') {
    announcePause({ state: 'running' })
  }
  return true
}
