import { attemptAsync } from 'es-toolkit'
import type { Nostalgist } from 'nostalgist'
import { setHostSeat } from './adapter.ts'
import {
  type Answer,
  closeRestart,
  getWaysIn,
  hasRestart,
  type Invitation,
  invite,
  offerRestart,
  type WaysIn,
} from './play-together-signal.ts'
import { hostGame, type HostOptions, type SharedPause } from './play-together.ts'
import { shareUpload } from './upload-share.ts'

// The game this device is sharing, if it is: one at a time, from the moment the host shares it until they stop
// or leave the game. It outlives the pause menu that started it, so it's kept here and not in the menu.
// Several guests can join, one for each of the console's other controllers: the game stays listed in Join a game until
// every place is taken, and is listed again when a guest leaves. Each guest has a connection of their own

/** A guest playing: as which player (counting from 1), and by their username when the server says */
export interface Guest {
  guest?: string
  player: number
}

export type Sharing =
  | { stage: 'failed' | 'idle' | 'starting' }
  /**
   * Shared: those who've joined, by player, which player the host is (the first unless they've moved), and whether
   * it's listed in Join a game for another
   */
  | { closed: number[]; guests: Guest[]; host: number; listed: boolean; pause: SharedPause; stage: 'sharing' }

export interface ShareOptions {
  /** The console's on-screen controls, by name */
  controls: string
  /** The emulator, and its console, for the guest's keys */
  core: string
  emulator: Nostalgist
  platform: string
  /** How many guests can join: the console's controllers, less the host's */
  places: number
  /** Has the host play from a seat, counting from 0: the emulator then reads their controls there (see setHostSeat) */
  seatHost?: (emulator: Nostalgist, place: number) => boolean
  /**
   * Hosts each guest some other way than with this page's emulator: a linked DS game gives each guest a console of
   * their own, whose frame makes the connection (see emulator/linked-ds/). The player told is the guest's seat
   */
  hostGuest?: (options: HostOptions) => Host
  /** For a linked DS game, the game in the library: each guest brings their own save of it (see emulator/linked-ds/) */
  rom?: string
  title: string
}

/** The host's side of one guest's connection. One made elsewhere (see hostGuest) has no connection here to read */
type Host = Pick<ReturnType<typeof hostGame>, 'accept' | 'offer' | 'rebind' | 'setPlayer' | 'tellPause'> &
  Partial<Pick<ReturnType<typeof hostGame>, 'limitSending'>> & {
    /**
     * Ends the guest's connection. One whose seat isn't free at once says when it is: a linked game's console is shut
     * down only after its friend has been sent its last save
     */
    close: () => Promise<void> | void
    connection?: RTCPeerConnection
    /** The seat kept for its guest from the moment they're invited, where there is one: a linked game's console */
    seat?: number
  }

/** What sharing is made of, given apart so it can be tried without a network or an emulator */
export interface SharingParts {
  getWaysIn: () => Promise<WaysIn>
  hostGame: (options: HostOptions) => Host
  invite: (invitation: Invitation) => Promise<{ answer: Promise<Answer>; withdraw: () => Promise<void> }>
  /**
   * Hands a guest whose connection was lost a new offer, through the mailbox under the token their answer came with,
   * and gives back their answer, if one comes; and forgets the mailbox once they've gone (see offerRestart)
   */
  restart?: {
    close: (token: string) => Promise<unknown>
    /** Whether the mailbox is still there, which the guest closes as they leave or join again afresh */
    has?: (token: string) => Promise<boolean | undefined>
    offer: (token: string, offer: string) => Promise<string | null | undefined>
  }
}

/** One device's sharing: what it is now, and the ways to start and stop it */
export function createSharing(parts: SharingParts) {
  let sharing: Sharing = { stage: 'idle' }
  let stop: (() => void) | undefined
  let connections: RTCPeerConnection[] = []
  // The host's say over who's playing, while a game is shared (see startSharing)
  let players:
    | {
        announce: (pause: SharedPause) => void
        close: (seat: number, closed: boolean) => void
        move: (from: number, to: number) => void
        moveHost: (to: number) => void
        rebind: (next: Nostalgist) => Promise<void>
        remove: (player: number) => void
      }
    | undefined
  const listeners = new Set<() => void>()
  // Who's listening for guests asking to pause or resume: the host's game, which decides for everyone
  const askListeners = new Set<(ask: 'pause' | 'resume', guest?: string) => void>()

  function set(next: Sharing) {
    sharing = next
    for (const listener of listeners) {
      listener()
    }
  }

  function getSharing() {
    return sharing
  }

  /** The connections to the guests who've joined, in the order they did: for reading how the picture is travelling */
  function getSharingConnections() {
    return sharing.stage === 'sharing' ? connections : []
  }

  /** Calls `listener` whenever what's being shared changes, until the function it returns is called */
  function subscribeSharing(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  /**
   * Stops sharing: every guest loses the game, and their controllers are taken away. Nothing happens when nothing's
   * shared
   */
  function stopSharing() {
    stop?.()
    stop = undefined
    players = undefined
    connections = []
    if (sharing.stage !== 'idle') {
      set({ stage: 'idle' })
    }
  }

  /** Shares the game `emulator` runs with as many guests as it has `places` for, who join it from Join a game */
  async function startSharing({
    controls,
    core,
    emulator: first,
    hostGuest = parts.hostGame,
    places,
    platform,
    rom,
    seatHost = setHostSeat,
    title,
  }: ShareOptions) {
    // The game's emulator: another after the game restarts where it is (see rebindSharing)
    let emulator = first
    // Which player the host is: the first, unless they move to another seat
    let hostPlayer = 1
    // Whether the game is paused for everyone, as each guest is told (see announcePause)
    // A game shared from its menu is paused as the sharing starts, which whoever joins is told
    let pause: SharedPause = first.getStatus?.() === 'paused' ? { state: 'paused' } : { state: 'running' }
    // The guest whose ask paused it, while it's paused by one: the pause is theirs, and goes when they do
    let pausedBy: Host | undefined
    // The seats the host has closed, which no one joining is given
    const closed = new Set<number>()
    // The host side of the guest invited and not yet joined, and those taken back as their last open seat was closed
    let pendingHost: Host | undefined
    const withdrawn = new WeakSet<Host>()
    stopSharing()
    set({ stage: 'starting' })
    // This sharing's own: once it's stopped, by the host or by another sharing starting, nothing it was waiting for
    // changes what's shown
    let stopped = false
    // Every guest's side of the game: those who've joined, and the one invited who hasn't yet
    const hosts = new Set<Host>()
    const joined: (Guest & { host: Host })[] = []
    // How many can join: fewer than `places` once a guest finds no controller left for them
    let room = places
    // The invitation listed now, and whether one is being made or listed, so there's never more than one
    let listing: Awaited<ReturnType<SharingParts['invite']>> | undefined
    let inviting = false
    // The token each guest makes a lost connection again by, where there's one (see SharingParts.restart)
    const restartTokens = new Map<Host, string>()
    // What each joined guest's picture can be sent at, as their connection last said, and when; shared out between them
    // once a second while there are two or more, when one's starved of the host's upload by another's (see shareUpload)
    const sending = new Map<Host, { at: number; target: number }>()
    const nextShare = shareUpload<Host>()
    let shareSending: ReturnType<typeof setInterval> | undefined
    function shareOut() {
      const now = performance.now()
      const targets = new Map(
        joined.flatMap(({ host }) => {
          const said = sending.get(host)
          return said && now - said.at < 3000 ? [[host, said.target] as const] : []
        }),
      )
      const caps = nextShare(targets)
      for (const { host } of joined) {
        // oxlint-disable-next-line typescript/no-floating-promises -- the browser sends it its own way if it won't take it
        host.limitSending?.(caps.get(host))
      }
    }
    function watchSending() {
      if (stopped || joined.length < 2) {
        clearInterval(shareSending)
        shareSending = undefined
        for (const { host } of joined) {
          // oxlint-disable-next-line typescript/no-floating-promises -- the browser sends it its own way if it won't take it
          host.limitSending?.(undefined)
        }
      } else {
        shareSending ??= setInterval(shareOut, 1000)
      }
    }
    function forgetRestart(host: Host) {
      const token = restartTokens.get(host)
      restartTokens.delete(host)
      if (token) {
        // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
        parts.restart?.close(token)
      }
    }

    stop = () => {
      stopped = true
      watchSending()
      // The host plays as the first player again, as everyone does alone
      if (hostPlayer !== 1) {
        seatHost(emulator, 0)
      }
      for (const host of hosts) {
        forgetRestart(host)
        // oxlint-disable-next-line typescript/no-floating-promises -- stopping can't wait for a seat to be freed
        host.close()
      }
      // Taken back in the background: nothing waits on it, and withdraw() answers for its own failures
      // oxlint-disable-next-line typescript/no-floating-promises -- stopping can't wait, and it can't fail
      listing?.withdraw()
    }
    function fail() {
      if (!stopped) {
        stopSharing()
        set({ stage: 'failed' })
      }
    }
    function show() {
      watchSending()
      if (stopped) {
        return
      }
      connections = joined.flatMap(({ host }) => (host.connection ? [host.connection] : []))
      const guests = joined
        .map(({ guest, player }) => ({ guest, player }))
        .toSorted((one, other) => one.player - other.player)
      set({
        closed: [...closed].toSorted((one, other) => one - other),
        guests,
        host: hostPlayer,
        listed: inviting,
        pause,
        stage: 'sharing',
      })
    }
    // Seats being freed, which the next guest isn't invited until they are: invited before, a linked game would find
    // the console still in use and have none to offer
    let freeing: Promise<unknown> = Promise.resolve()
    function letGo(host: Host) {
      const closed = host.close()
      if (closed) {
        freeing = Promise.allSettled([freeing, closed])
      }
      hosts.delete(host)
      sending.delete(host)
    }
    // The invitation is spent: answered and joined, or answered by a device that never reached this one, or lost
    function unlist() {
      inviting = false
      listing = undefined
    }

    // The host moved to another seat; a guest already there takes the host's last one, so the two swap
    function moveHostTo(to: number) {
      const from = hostPlayer
      if (stopped || from === to || closed.has(to)) {
        return
      }
      const there = joined.find((each) => each.player === to)
      there?.host.setPlayer(undefined)
      if (!seatHost(emulator, to - 1)) {
        there?.host.setPlayer(to)
        return
      }
      hostPlayer = to
      if (there?.host.setPlayer(from)) {
        there.player = from
      }
      show()
    }

    players = {
      // The game paused, resuming or running again, told to every guest
      announce(next) {
        pause = next
        if (next.state !== 'paused' || !next.by) {
          pausedBy = undefined
        }
        for (const { host } of joined) {
          host.tellPause(next)
        }
        show()
      },
      // A seat closed or opened again: closing the last open one takes the game out of Join a game, opening one lists it
      close(seat, isClosed) {
        const taken = seat === hostPlayer || joined.some((each) => each.player === seat)
        if (stopped || taken || seat < 1 || seat > places + 1) {
          return
        }
        if (isClosed) {
          closed.add(seat)
        } else {
          closed.delete(seat)
        }
        // Nor is anyone invited to a seat left to take it once it's closed: a linked game's next console
        if ((openSeats() === 0 || (isClosed && pendingHost?.seat === seat)) && pendingHost) {
          withdrawn.add(pendingHost)
          letGo(pendingHost)
          pendingHost = undefined
          // oxlint-disable-next-line typescript/no-floating-promises -- withdraw() answers for its own failures
          listing?.withdraw()
          unlist()
        }
        show()
        // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
        inviteAnother()
      },
      // A guest moved to another player; one already there takes the first's place, so the two swap. Moved to the host's
      // seat, the host takes theirs
      move(from, to) {
        const moving = joined.find((each) => each.player === from)
        if (stopped || !moving || from === to || closed.has(to)) {
          return
        }
        if (to === hostPlayer) {
          moveHostTo(from)
          return
        }
        const there = joined.find((each) => each.player === to)
        if (there) {
          moving.host.setPlayer(undefined)
          there.host.setPlayer(from)
          there.player = from
        }
        if (moving.host.setPlayer(to)) {
          moving.player = to
        } else {
          moving.host.setPlayer(from)
        }
        show()
      },
      moveHost: moveHostTo,
      // The game restarted where it was in `next`: every guest is carried over to it, and anyone invited is invited to it
      async rebind(next) {
        emulator = next
        if (hostPlayer !== 1) {
          seatHost(next, hostPlayer - 1)
        }
        await Promise.all([...hosts].map((host) => host.rebind(next)))
      },
      // A guest the host lets go: their game ends, and their place is offered again
      remove(player) {
        const index = joined.findIndex((each) => each.player === player)
        if (stopped || index === -1) {
          return
        }
        letGo(joined[index].host)
        joined.splice(index, 1)
        show()
        // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
        inviteAnother()
      },
    }

    let waysIn: WaysIn
    try {
      waysIn = await parts.getWaysIn()
    } catch {
      fail()
      return
    }
    if (stopped) {
      return
    }

    // How many seats someone joining could take: not the host's, a guest's, or one the host closed
    function openSeats() {
      let open = 0
      for (let seat = 1; seat <= places + 1; seat += 1) {
        if (seat !== hostPlayer && !closed.has(seat) && !joined.some((each) => each.player === seat)) {
          open += 1
        }
      }
      return open
    }

    /** Lists the game for one more guest, unless it's listed already or every open seat is taken */
    async function inviteAnother() {
      if (stopped || inviting || joined.length >= room || openSeats() === 0) {
        return
      }
      inviting = true
      await freeing
      if (stopped || joined.length >= room || openSeats() === 0) {
        inviting = false
        return
      }
      let guest: string | undefined
      let host: Host
      try {
        host = hostGuest({
          canvas: emulator.getCanvas(),
          // The seats the host closed, by their place among the emulator's controllers, which the guest isn't given
          closedPlaces: () => new Set([...closed].map((seat) => seat - 1)),
          emulator,
          iceServers: waysIn.iceServers,
          onAsk(ask) {
            if (!stopped) {
              // Before the game hears it, which says at once who paused (see announce)
              pausedBy = ask === 'pause' ? host : undefined
              for (const listener of askListeners) {
                listener(ask, guest)
              }
            }
          },
          onGuest(connected, player) {
            if (stopped) {
              return
            }
            if (connected && player) {
              pendingHost = undefined
              joined.push({ guest, host, player })
              // A guest joining a paused game sees it so
              host.tellPause(pause)
              unlist()
              show()
              // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
              inviteAnother()
              return
            }
            forgetRestart(host)
            letGo(host)
            const index = joined.findIndex((each) => each.host === host)
            if (index === -1) {
              // The guest answered but their device couldn't reach this one, or there's no controller left for them
              unlist()
              if (joined.length === 0) {
                fail()
                return
              }
              if (connected) {
                room = joined.length
              }
            } else {
              // A guest who leaves gives up their place, and the game is listed again: after the last one too, so a
              // guest who lost their connection can come back
              joined.splice(index, 1)
            }
            show()
            // A game its leaving guest paused runs again, as if they'd resumed it: no one else chose to stop
            if (pausedBy === host && pause.state === 'paused') {
              pausedBy = undefined
              for (const listener of askListeners) {
                listener('resume', guest)
              }
            }
            // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
            inviteAnother()
          },
          onSending(target) {
            if (target !== undefined) {
              sending.set(host, { at: performance.now(), target })
            }
          },
          places: room,
          reachableAt: waysIn.address,
          async restart(offer) {
            const token = restartTokens.get(host)
            return token && !stopped ? await parts.restart?.offer(token, offer) : undefined
          },
          async stillThere() {
            const token = restartTokens.get(host)
            return token && !stopped ? await parts.restart?.has?.(token) : undefined
          },
        })
      } catch {
        // No guest can be hosted now, as in a linked game with no console left: nothing is listed
        inviting = false
        if (joined.length === 0) {
          fail()
        } else {
          show()
        }
        return
      }
      hosts.add(host)
      pendingHost = host
      try {
        const offer = await host.offer()
        if (stopped) {
          return
        }
        const made = await parts.invite({ controls, core, offer, platform, rom, title })
        listing = made
        if (stopped) {
          await made.withdraw()
          // Its answer, which can no longer come, is let go
          await attemptAsync(async () => await made.answer)
          return
        }
        show()
        const answered = await made.answer
        if (stopped) {
          return
        }
        guest = answered.guest || undefined
        if (answered.restart) {
          restartTokens.set(host, answered.restart)
        }
        await host.accept(answered.answer)
      } catch {
        // Taken back by the host closing the last open seat, it's already let go of
        if (stopped || withdrawn.has(host)) {
          return
        }
        // The invitation couldn't be made, or was lost before anyone answered it
        letGo(host)
        unlist()
        if (joined.length === 0) {
          fail()
        } else {
          show()
        }
      }
    }

    await inviteAnother()
  }

  /** Moves the guest playing as `from` to `to`, swapping with whoever plays as that; nothing while nothing's shared */
  function movePlayer(from: number, to: number) {
    players?.move(from, to)
  }

  /** Tells everyone sharing the game whether it's paused, by whom, or counting down to run again */
  function announcePause(pause: SharedPause) {
    players?.announce(pause)
  }

  /** Calls `listener` whenever a guest asks to pause or resume, until the function it returns is called */
  function subscribeAsks(listener: (ask: 'pause' | 'resume', guest?: string) => void) {
    askListeners.add(listener)
    return () => {
      askListeners.delete(listener)
    }
  }

  /** Closes an empty seat, which no one joining is then given, or opens it again; nothing while nothing's shared */
  function closeSeat(seat: number, closed: boolean) {
    players?.close(seat, closed)
  }

  /** Has the host play as `player`, swapping with a guest who plays as that; nothing while nothing's shared */
  function moveHost(player: number) {
    players?.moveHost(player)
  }

  /** Carries what's shared over to `next`, the emulator the game restarted in where it was; nothing while nothing's shared */
  async function rebindSharing(next: Nostalgist) {
    await players?.rebind(next)
  }

  /** Lets go of the guest playing as `player`, whose game ends, and lists the game again for someone else */
  function removePlayer(player: number) {
    players?.remove(player)
  }

  return {
    announcePause,
    closeSeat,
    getSharing,
    getSharingConnections,
    moveHost,
    movePlayer,
    rebindSharing,
    removePlayer,
    startSharing,
    stopSharing,
    subscribeAsks,
    subscribeSharing,
  }
}

export const {
  announcePause,
  closeSeat,
  getSharing,
  getSharingConnections,
  moveHost,
  movePlayer,
  rebindSharing,
  removePlayer,
  startSharing,
  stopSharing,
  subscribeAsks,
  subscribeSharing,
} = createSharing({
  getWaysIn,
  hostGame,
  invite,
  restart: {
    close: closeRestart,
    has: hasRestart,
    // Waited for no longer than the host waits before making the connection again once more (see hostGame)
    offer: (token, offer) => offerRestart({ offer, token, within: 20_000 }),
  },
})
