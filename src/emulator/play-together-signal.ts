import { attemptAsync } from 'es-toolkit'
import { client, parseResponse } from '#@/api/client.ts'
import { DetailedError } from '#@/api/request.ts'
import { failureCode } from './nas-games.ts'

// How a host and a guest swap the two pieces of text that let their browsers find each other: through the server. The
// host leaves an invitation, which is listed in Join a game under a short code the server gives it; the guest picks it
// there and leaves their answer, which the host collects. After that the server has no part, unless the two lose
// their connection: then they swap the same two pieces again to make it anew, through a mailbox only they can use

/** What a host hands a guest: how to reach the game, and what it is */
export interface Invitation {
  /** The console's on-screen controls, by name, for a guest on a touch screen */
  controls: string
  /** The emulator the game is played with, and its console: the guest's keys are the ones they'd play it with */
  core?: string
  /** The host's name */
  host?: string
  /** The host's offer */
  offer: string
  platform?: string
  /** For a console of a linked DS game, the host's game, for the guest's own save of it (see emulator/linked-ds/) */
  rom?: string
  /** For a console of a linked DS game, as the guest finds it: their own copy of the game, if they have it */
  save?: { rom?: string }
  /** The game's name */
  title: string
  /** A console of a linked pair on the server, which has no snapshots */
  linked?: boolean
  /** For a game on the server in this player's library, the game their play time is counted for */
  playRom?: string
  /** For a game on the server, the place in it kept for this browser, which its answer is for */
  place?: string
  /** A game on the server that the player looking it up started, who can end it */
  startedHere?: boolean
}

/** The ways two browsers can find each other, besides those each lists itself */
export interface WaysIn {
  /** The address this browser reaches the server from, which the other can probably reach it at too; '' if unknown */
  address: string
  /**
   * The relay on the server, for when they can't reach each other at all: a friend's device on another tailnet, say,
   * which reaches the server and nothing else. None when the server has none
   */
  iceServers: RTCIceServer[]
}

/** The ways the other browser can reach this one (see WaysIn), or none when the server can't say */
export async function getWaysIn(): Promise<WaysIn> {
  try {
    const { address, iceServers } = await parseResponse(client.play_together.address.$get())
    return { address, iceServers: iceServers ?? [] }
  } catch {
    return { address: '', iceServers: [] }
  }
}

/** A game anyone signed in may join: what it is, whose, and the code that joins it */
export type OpenGame = Awaited<ReturnType<typeof listOpenGames>>[number]

/** The games being shared that anyone signed in may join */
export function listOpenGames() {
  return parseResponse(client.play_together.invitations.$get())
}

/**
 * A guest's answer to an invitation, the username of whoever sent it, when the server says, and the token the two of
 * them make their connection again by, should it be lost (see offerRestart), when there's one
 */
export interface Answer {
  answer: string
  guest?: string
  restart?: string
}

// How long to wait before asking for the answer again after asking failed, longer each time it fails in a row
const retryDelays = [1000, 2000, 5000]

function isPassingStatus(status: number) {
  return status >= 500 || status === 408 || status === 429
}

/**
 * Whether asking again could go better: the request never got an answer, or what's in front of the server answered for
 * it while it restarts. The server's own failure, such as there being no invitation by that code, is final
 */
function isPassing(error: unknown) {
  if (error instanceof TypeError) {
    return true
  }
  if (error instanceof Response) {
    return isPassingStatus(error.status)
  }
  return error instanceof DetailedError && isPassingStatus(error.statusCode)
}

/**
 * Waits `ms`, or less if the page is shown again or the browser finds the network back meanwhile, or not at all once
 * `signal` is aborted
 */
function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = new AbortController()
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      done.abort()
      resolve()
    }
    signal.addEventListener('abort', finish, { signal: done.signal })
    // The network back, as the browser tells it, is worth asking again at once
    globalThis.addEventListener?.('online', finish, { signal: done.signal })
    globalThis.document?.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') {
          finish()
        }
      },
      { signal: done.signal },
    )
  })
}

/**
 * Leaves `invitation` for a guest: it's listed in Join a game for everyone signed in. `answer` is the guest's answer
 * once they've joined; it never comes if `withdraw()` is called first, which also takes the invitation back
 */
export async function invite(invitation: Invitation) {
  const { code } = await parseResponse(client.play_together.invitations.$post({ json: invitation }))
  const param = { code }
  const stop = new AbortController()

  async function waitForAnswer(): Promise<Answer> {
    // The server keeps each request waiting a while for the answer, then says to ask again. A request that fails, as
    // one does while a phone has the page in the background, is made again: only the server no longer
    // having the invitation, its time over, ends the wait
    let failures = 0
    while (!stop.signal.aborted) {
      const [error, answered] = await attemptAsync(() =>
        parseResponse(
          client.play_together.invitations[':code'].answer.$get({ param }, { init: { signal: stop.signal } }),
        ),
      )
      if (answered) {
        return answered
      }
      if (!error) {
        failures = 0
        continue
      }
      if (stop.signal.aborted || !isPassing(error)) {
        throw error
      }
      await pause(retryDelays[Math.min(failures, retryDelays.length - 1)], stop.signal)
      failures += 1
    }
    throw new Error('The invitation was withdrawn')
  }

  return {
    answer: waitForAnswer(),
    async withdraw() {
      stop.abort()
      try {
        await parseResponse(client.play_together.invitations[':code'].$delete({ param }))
      } catch {
        // Already gone: collected, or forgotten after its time
      }
    },
  }
}

/**
 * The invitation left under `code`, and ways to answer it, or to give it back unanswered for someone else to join at
 * once. Throws when there's none by that code
 */
export async function findInvitation(code: string) {
  const param = { code }
  const invitation: Invitation = await parseResponse(client.play_together.invitations[':code'].$get({ param }))
  return {
    /** Leaves the guest's answer; returns the token the two make their connection again by, if there's one */
    async answer(text: string) {
      const { place } = invitation
      const answered = await parseResponse(
        client.play_together.invitations[':code'].answer.$post({ json: { answer: text, place }, param }),
      )
      return typeof answered === 'object' && answered && typeof answered.restart === 'string'
        ? answered.restart
        : undefined
    },
    async giveBack() {
      await attemptAsync(() => parseResponse(client.play_together.invitations[':code'].$delete({ param })))
    },
    invitation,
  }
}

/**
 * The host's side of making a lost connection again, through the mailbox under `token`: leaves `offer` for the guest,
 * and returns their answer; nothing if none comes within `within` ms, as from a guest still out of reach; or null when
 * the mailbox is gone, closed by the guest, who left or is joining again afresh. A failed request is made again
 * meanwhile, as one does while the network comes back
 */
export async function offerRestart({
  offer,
  signal,
  token,
  within,
}: {
  offer: string
  signal?: AbortSignal
  token: string
  within: number
}) {
  const param = { token }
  const stop = AbortSignal.any([AbortSignal.timeout(within), ...(signal ? [signal] : [])])
  let round: number | undefined
  async function ask() {
    if (round === undefined) {
      const offered = await parseResponse(
        client.play_together.restarts[':token'].offer.$post({ json: { offer }, param }, { init: { signal: stop } }),
      )
      round = offered.round
    }
    const query = { round: String(round) }
    return await parseResponse(
      client.play_together.restarts[':token'].answer.$get({ param, query }, { init: { signal: stop } }),
    )
  }
  let failures = 0
  while (!stop.aborted) {
    const [error, value] = await attemptAsync(ask)
    if (value) {
      return value.answer
    }
    if (!error) {
      failures = 0
      continue
    }
    if (stop.aborted) {
      return
    }
    // Only the mailbox being gone says the guest has gone: whatever else fails is tried again until the time's up
    if (failureCode(error) === 'together_no_restart') {
      return null
    }
    await pause(retryDelays[Math.min(failures, retryDelays.length - 1)], stop)
    failures += 1
  }
}

/**
 * The guest's side of making a lost connection again, through the mailbox under `token`: waits for each new offer the
 * host leaves and answers it with what `answer` makes of it, until `signal` is aborted. Offers up to `after` (counting
 * from 1) were answered already. Returns the last offer answered, for the next wait to start after
 */
export async function answerRestarts({
  after = 0,
  answer,
  signal,
  token,
}: {
  after?: number
  answer: (offer: string) => Promise<string>
  signal: AbortSignal
  token: string
}) {
  const param = { token }
  let last = after
  async function answerNext() {
    const offered = await parseResponse(
      client.play_together.restarts[':token'].offer.$get(
        { param, query: { after: String(last) } },
        { init: { signal } },
      ),
    )
    if (offered) {
      const text = await answer(offered.offer)
      last = offered.round
      await parseResponse(
        client.play_together.restarts[':token'].answer.$post(
          { json: { answer: text }, param, query: { round: String(offered.round) } },
          { init: { signal } },
        ),
      )
    }
  }
  let failures = 0
  while (!signal.aborted) {
    const [error] = await attemptAsync(answerNext)
    // An answer to an offer the host has replaced since is let go: the next is waited for
    if (!error || failureCode(error) === 'together_old_offer') {
      failures = 0
      continue
    }
    // Only the mailbox being gone ends it: whatever else fails, as anything may while the network comes and goes, is
    // tried again, or the next offer would never be answered
    if (signal.aborted || failureCode(error) === 'together_no_restart') {
      break
    }
    await pause(retryDelays[Math.min(failures, retryDelays.length - 1)], signal)
    failures += 1
  }
  return last
}

/**
 * Whether the mailbox under `token` is still there: false once the other of the two has closed it, as they leave or
 * join again afresh; nothing if the server couldn't say
 */
export async function hasRestart(token: string) {
  const [error] = await attemptAsync(() =>
    parseResponse(client.play_together.restarts[':token'].$get({ param: { token } })),
  )
  if (!error) {
    return true
  }
  return failureCode(error) === 'together_no_restart' ? false : undefined
}

/** Forgets the mailbox under `token`, once the two stop playing together. False if the server couldn't be told */
export async function closeRestart(token: string) {
  const [error] = await attemptAsync(() =>
    parseResponse(client.play_together.restarts[':token'].$delete({ param: { token } })),
  )
  return !error
}
