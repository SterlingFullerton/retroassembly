import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { noop } from 'es-toolkit'
import type { Nostalgist } from 'nostalgist'
import { createSharing, type Guest, type ShareOptions, type SharingParts } from '#@/emulator/play-together-session.ts'
import {
  type Answer,
  answerRestarts,
  closeRestart,
  hasRestart,
  invite,
  offerRestart,
} from '#@/emulator/play-together-signal.ts'
import type { HostOptions } from '#@/emulator/play-together.ts'

/** A promise and the means to settle it from outside */
function deferred<T>() {
  return Promise.withResolvers<T>()
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status })
}

function flush() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

// Sharing with stand-ins for the network and the emulator, each step held until the test lets it go
function fakeParts() {
  const address = deferred<string>()
  const invited = deferred<undefined>()
  const hosts: {
    accepted?: string
    closed: boolean
    onAsk: NonNullable<HostOptions['onAsk']>
    onGuest: NonNullable<HostOptions['onGuest']>
    places?: number
    restart?: HostOptions['restart']
    stillThere?: HostOptions['stillThere']
    /** The player its guest's controller is, as the host last moved it */
    player?: number
  }[] = []
  const invitations: { answer: ReturnType<typeof deferred<Answer>>; withdrawn: boolean }[] = []
  const parts: SharingParts = {
    getWaysIn: async () => ({ address: await address.promise, iceServers: [] }),
    hostGame(options) {
      const host = {
        closed: false,
        onAsk: options.onAsk ?? noop,
        onGuest: options.onGuest ?? noop,
        places: options.places,
        restart: options.restart,
        stillThere: options.stillThere,
      } as (typeof hosts)[number]
      hosts.push(host)
      return {
        accept(answer: string) {
          host.accepted = answer
          return Promise.resolve()
        },
        close() {
          host.closed = true
        },
        // Told apart by the order they were made in
        connection: { made: hosts.length } as unknown as RTCPeerConnection,
        offer: () => Promise.resolve('offer'),
        rebind: () => Promise.resolve(),
        setPlayer(player?: number) {
          if (
            player !== undefined &&
            hosts.some((other) => other !== host && !other.closed && other.player === player)
          ) {
            return false
          }
          host.player = player
          return true
        },
        tellPause: noop,
      }
    },
    async invite() {
      await invited.promise
      const invitation = { answer: deferred<Answer>(), withdrawn: false }
      invitations.push(invitation)
      return {
        answer: invitation.answer.promise,
        withdraw() {
          invitation.withdrawn = true
          invitation.answer.reject(new Error('withdrawn'))
          return Promise.resolve()
        },
      }
    },
  }
  return { address, hosts, invitations, invited, parts }
}

// A console with two controllers: one guest
// The seats the host plays from, as the emulator would be told: the first, unless moved
const seated: number[] = []

const game = {
  controls: 'snes',
  core: 'snes9x',
  emulator: { getCanvas: () => ({}) } as unknown as Nostalgist,
  places: 1,
  platform: 'snes',
  seatHost: (_emulator: Nostalgist, place: number) => {
    seated.push(place)
    return true
  },
  title: 'A game',
} satisfies ShareOptions

// A console with four: three guests
const fourPlayers = { ...game, controls: 'n64', core: 'mupen64plus_next', places: 3, platform: 'n64' }

/** Starts sharing with the network's steps let go at once, waiting until the first invitation is listed */
// Every sharing a test starts, stopped after it: one with two guests or more keeps a timer going (see shareUpload)
const sharings: ReturnType<typeof createSharing>[] = []
afterEach(() => {
  for (const sharing of sharings.splice(0)) {
    sharing.stopSharing()
  }
})

async function share(options: ShareOptions = game) {
  const fake = fakeParts()
  const sharing = createSharing(fake.parts)
  sharings.push(sharing)
  const started = sharing.startSharing(options)
  fake.address.resolve('')
  fake.invited.resolve(undefined)
  await flush()
  return { ...fake, sharing, started }
}

/** The guest who answered invitation `index` joins as `player` */
async function join(fake: Awaited<ReturnType<typeof share>>, index: number, { guest, player }: Guest) {
  fake.invitations[index].answer.resolve({ answer: `answer ${index}`, guest })
  await flush()
  fake.hosts[index].onGuest(true, player)
  await flush()
}

await describe('sharing a game', async () => {
  await it("passes a guest's lost connection to the server to make again, by their token, and forgets it as they go", async () => {
    const fake = fakeParts()
    const offered: [string, string][] = []
    const closedTokens: string[] = []
    fake.parts.restart = {
      close(token) {
        closedTokens.push(token)
        return Promise.resolve()
      },
      has(token) {
        return Promise.resolve(token === 'token-sam' && !closedTokens.includes(token))
      },
      offer(token, offer) {
        offered.push([token, offer])
        return Promise.resolve(`answer to ${offer}`)
      },
    }
    const sharing = createSharing(fake.parts)
    // oxlint-disable-next-line typescript/no-floating-promises -- sharing goes on in the background
    sharing.startSharing(game)
    fake.address.resolve('')
    fake.invited.resolve(undefined)
    await flush()
    // Before the guest answers there's no token, so nothing to make again with
    assert.equal(await fake.hosts[0].restart?.('too soon'), undefined)
    assert.equal(await fake.hosts[0].stillThere?.(), undefined)
    fake.invitations[0].answer.resolve({ answer: 'answer 0', guest: 'sam', restart: 'token-sam' })
    await flush()
    fake.hosts[0].onGuest(true, 2)
    await flush()
    assert.equal(await fake.hosts[0].restart?.('new offer'), 'answer to new offer')
    assert.deepEqual(offered, [['token-sam', 'new offer']])
    // Asked after by the same token
    assert.equal(await fake.hosts[0].stillThere?.(), true)
    fake.hosts[0].onGuest(false)
    await flush()
    assert.deepEqual(closedTokens, ['token-sam'])
    assert.equal(await fake.hosts[0].restart?.('after leaving'), undefined)
    assert.equal(await fake.hosts[0].stillThere?.(), undefined)
    sharing.stopSharing()
  })

  await it('waits for a guest, then shows who joined and as which player', async () => {
    const fake = await share()
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    await join(fake, 0, { guest: 'sam', player: 2 })
    await fake.started
    assert.equal(fake.hosts[0].accepted, 'answer 0')
    assert.equal(fake.hosts[0].places, 1)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: 'sam', player: 2 }],
      host: 1,
      listed: false,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    // Every place is taken: no one else is invited
    assert.equal(fake.hosts.length, 1)
  })

  await it('still says a guest joined when the server doesn’t say who', async () => {
    const fake = await share()
    await join(fake, 0, { player: 2 })
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: undefined, player: 2 }],
      host: 1,
      listed: false,
      pause: { state: 'running' },
      stage: 'sharing',
    })
  })

  await it('makes nothing when stopped while it asks for its address', async () => {
    const { address, hosts, parts } = fakeParts()
    const sharing = createSharing(parts)
    const started = sharing.startSharing(game)
    sharing.stopSharing()
    address.resolve('')
    await started
    assert.equal(hosts.length, 0)
    assert.equal(sharing.getSharing().stage, 'idle')
  })

  await it('takes the invitation back when stopped before it was made', async () => {
    const { address, hosts, invitations, invited, parts } = fakeParts()
    const sharing = createSharing(parts)
    const started = sharing.startSharing(game)
    address.resolve('')
    await flush()
    sharing.stopSharing()
    invited.resolve(undefined)
    await started
    assert.equal(hosts[0].closed, true)
    assert.equal(invitations[0].withdrawn, true)
    assert.equal(sharing.getSharing().stage, 'idle')
  })

  await it('can invite again when the first guest answered but was never reached', async () => {
    const fake = await share()
    fake.invitations[0].answer.resolve({ answer: 'answer' })
    await fake.started
    fake.hosts[0].onGuest(false)
    assert.equal(fake.sharing.getSharing().stage, 'failed')
    assert.equal(fake.hosts[0].closed, true)
  })

  await it('is listed again when the last guest leaves', async () => {
    const fake = await share()
    await join(fake, 0, { player: 2 })
    fake.hosts[0].onGuest(false)
    await flush()
    const sharing = fake.sharing.getSharing()
    assert.equal(sharing.stage, 'sharing')
    assert.deepEqual((sharing as { guests: Guest[] }).guests, [])
    assert.deepEqual(fake.sharing.getSharingConnections(), [])
    assert.equal(fake.hosts[0].closed, true)
    assert.equal(fake.invitations.length, 2)
  })

  await it('offers a seat again only once the guest who left it has freed it', async () => {
    // As a linked game hosts its guests: one console, shut down a while after its guest is let go, and none to give
    // while it's still in use
    const fake = fakeParts()
    let inUse = false
    const freed = deferred<undefined>()
    const made: { onGuest: NonNullable<HostOptions['onGuest']> }[] = []
    const sharing = createSharing(fake.parts)
    const started = sharing.startSharing({
      ...game,
      hostGuest(options) {
        if (inUse) {
          throw new Error('No console left to join')
        }
        inUse = true
        made.push({ onGuest: options.onGuest ?? noop })
        return {
          accept: () => Promise.resolve(),
          async close() {
            await freed.promise
            inUse = false
          },
          offer: () => Promise.resolve('offer'),
          rebind: () => Promise.resolve(),
          setPlayer: () => true,
          tellPause: noop,
        }
      },
    })
    fake.address.resolve('')
    fake.invited.resolve(undefined)
    await flush()
    fake.invitations[0].answer.resolve({ answer: 'answer', guest: 'sam' })
    await flush()
    made[0].onGuest(true, 2)
    await flush()
    made[0].onGuest(false)
    await flush()
    // Still being freed: the game goes on being shared, with nothing listed yet
    assert.equal(sharing.getSharing().stage, 'sharing')
    assert.equal(made.length, 1)
    freed.resolve(undefined)
    await flush()
    assert.equal(sharing.getSharing().stage, 'sharing')
    assert.equal(made.length, 2)
    assert.equal(fake.invitations.length, 2)
    sharing.stopSharing()
    await started
  })

  await it('resumes a game its leaving guest paused', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    await join(fake, 1, { guest: 'ada', player: 3 })
    const asks: string[] = []
    fake.sharing.subscribeAsks((ask, guest) => {
      asks.push(`${ask} ${guest}`)
      // The host's game pauses for everyone as a guest asks, and says who
      if (ask === 'pause') {
        fake.sharing.announcePause({ by: guest, state: 'paused' })
      }
    })
    fake.hosts[0].onAsk('pause')
    fake.hosts[1].onGuest(false)
    assert.deepEqual(asks, ['pause sam'])
    fake.hosts[0].onGuest(false)
    assert.deepEqual(asks, ['pause sam', 'resume sam'])
  })

  await it('leaves a game the host paused as it is when a guest leaves', async () => {
    const fake = await share()
    await join(fake, 0, { guest: 'sam', player: 2 })
    const asks: string[] = []
    fake.sharing.subscribeAsks((ask) => asks.push(ask))
    fake.hosts[0].onAsk('pause')
    fake.sharing.announcePause({ state: 'paused' })
    fake.hosts[0].onGuest(false)
    assert.deepEqual(asks, ['pause'])
  })

  await it('fails when the invitation is lost while it waits for the first answer', async () => {
    const fake = await share()
    fake.invitations[0].answer.reject(new Error('gone'))
    await fake.started
    assert.equal(fake.sharing.getSharing().stage, 'failed')
  })

  await it('keeps a new sharing when the one it replaced hears its guest leave', async () => {
    const fake = await share()
    await join(fake, 0, { player: 2 })
    const second = fake.sharing.startSharing(game)
    await flush()
    // The first guest's connection, closing, says they left
    fake.hosts[0].onGuest(false)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations[1].withdrawn, false)
    fake.sharing.stopSharing()
    await second
  })
})

await describe('sharing a game with several guests', async () => {
  await it('stays listed until every controller is taken', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: 'sam', player: 2 }],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations.length, 2)
    await join(fake, 1, { guest: 'ada', player: 3 })
    await join(fake, 2, { guest: 'lin', player: 4 })
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [
        { guest: 'sam', player: 2 },
        { guest: 'ada', player: 3 },
        { guest: 'lin', player: 4 },
      ],
      host: 1,
      listed: false,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations.length, 3)
    assert.deepEqual(
      fake.sharing.getSharingConnections().map((connection) => (connection as unknown as { made: number }).made),
      [1, 2, 3],
    )
  })

  await it('is listed again when a guest leaves, and the others play on', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    await join(fake, 1, { guest: 'ada', player: 3 })
    await join(fake, 2, { guest: 'lin', player: 4 })
    fake.hosts[1].onGuest(false)
    await flush()
    assert.equal(fake.hosts[1].closed, true)
    assert.equal(fake.hosts[0].closed, false)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [
        { guest: 'sam', player: 2 },
        { guest: 'lin', player: 4 },
      ],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations.length, 4)
  })

  await it('lists the game again when a later guest can’t be reached, rather than failing', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    fake.invitations[1].answer.resolve({ answer: 'answer' })
    await flush()
    fake.hosts[1].onGuest(false)
    await flush()
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: 'sam', player: 2 }],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations.length, 3)
  })

  await it('stops listing when a guest finds every controller taken', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    // A controller plugged in at the host's device took the next place
    fake.invitations[1].answer.resolve({ answer: 'answer' })
    await flush()
    fake.hosts[1].onGuest(true)
    await flush()
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: 'sam', player: 2 }],
      host: 1,
      listed: false,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations.length, 2)
  })

  await it('moves a guest to a free player, and swaps two guests', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    await join(fake, 1, { guest: 'ada', player: 3 })
    fake.hosts[0].player = 2
    fake.hosts[1].player = 3
    fake.sharing.movePlayer(2, 4)
    assert.equal(fake.hosts[0].player, 4)
    fake.sharing.movePlayer(4, 3)
    assert.equal(fake.hosts[0].player, 3)
    assert.equal(fake.hosts[1].player, 4)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [
        { guest: 'sam', player: 3 },
        { guest: 'ada', player: 4 },
      ],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
  })

  await it('lets go of a guest the host removes, and lists the game again', async () => {
    const fake = await share()
    await join(fake, 0, { guest: 'sam', player: 2 })
    assert.equal(fake.invitations.length, 1)
    fake.sharing.removePlayer(2)
    await flush()
    assert.equal(fake.hosts[0].closed, true)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [],
      host: 1,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    assert.equal(fake.invitations.length, 2)
  })

  await it('moves the host to another seat, swapping with the guest there', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    fake.hosts[0].player = 2
    fake.sharing.moveHost(2)
    assert.equal(seated.at(-1), 1)
    assert.equal(fake.hosts[0].player, 1)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: 'sam', player: 1 }],
      host: 2,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    fake.sharing.moveHost(4)
    assert.equal(seated.at(-1), 3)
    assert.equal((fake.sharing.getSharing() as { host: number }).host, 4)
    // Stopping seats the host first again
    fake.sharing.stopSharing()
    assert.equal(seated.at(-1), 0)
  })

  await it("moves a guest into the host's seat, the host taking the guest's", async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 3 })
    fake.hosts[0].player = 3
    fake.sharing.movePlayer(3, 1)
    assert.equal(seated.at(-1), 2)
    assert.equal(fake.hosts[0].player, 1)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [],
      guests: [{ guest: 'sam', player: 1 }],
      host: 3,
      listed: true,
      pause: { state: 'running' },
      stage: 'sharing',
    })
  })

  await it('takes the game out of Join a game when the host closes the last open seat, and lists it as one opens', async () => {
    const fake = await share()
    // A console with two controllers: the host's, and seat 2, which is listed
    assert.equal(fake.invitations.length, 1)
    fake.sharing.closeSeat(2, true)
    await flush()
    assert.equal(fake.invitations[0].withdrawn, true)
    assert.equal(fake.hosts[0].closed, true)
    assert.deepEqual(fake.sharing.getSharing(), {
      closed: [2],
      guests: [],
      host: 1,
      listed: false,
      pause: { state: 'running' },
      stage: 'sharing',
    })
    fake.sharing.closeSeat(2, false)
    await flush()
    assert.equal(fake.invitations.length, 2)
    assert.equal((fake.sharing.getSharing() as { listed: boolean }).listed, true)
  })

  await it('keeps a closed seat listed while others are open, and never moves anyone into it', async () => {
    const fake = await share(fourPlayers)
    fake.sharing.closeSeat(3, true)
    await flush()
    assert.equal(fake.invitations[0].withdrawn, false)
    await join(fake, 0, { guest: 'sam', player: 2 })
    fake.hosts[0].player = 2
    fake.sharing.movePlayer(2, 3)
    assert.equal(fake.hosts[0].player, 2)
    fake.sharing.moveHost(3)
    assert.equal((fake.sharing.getSharing() as { host: number }).host, 1)
  })

  await it('takes every guest’s game away when stopped', async () => {
    const fake = await share(fourPlayers)
    await join(fake, 0, { guest: 'sam', player: 2 })
    await join(fake, 1, { guest: 'ada', player: 3 })
    fake.sharing.stopSharing()
    assert.deepEqual(
      fake.hosts.map(({ closed }) => closed),
      [true, true, true],
    )
    assert.equal(fake.invitations[2].withdrawn, true)
    assert.equal(fake.sharing.getSharing().stage, 'idle')
  })
})

await describe('waiting for a guest’s answer', async () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  await it('asks again after no answer yet, and after a request that failed', async () => {
    const answers: (() => Response)[] = [
      () => json(null),
      () => {
        throw new TypeError('Load failed')
      },
      () => json({ answer: 'answer', guest: 'sam' }),
    ]
    // oxlint-disable-next-line typescript/require-await -- a failed request is a rejection, as fetch's is
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return json({ code: 'CODE' })
      }
      const next = answers.shift()
      assert.ok(next, `unexpected request to ${String(input)}`)
      return next()
    }
    const invitation = await invite({ controls: 'snes', offer: 'offer', title: 'A game' })
    assert.deepEqual(await invitation.answer, { answer: 'answer', guest: 'sam' })
    assert.equal(answers.length, 0)
  })

  await it('stops when the server no longer has the invitation', async () => {
    globalThis.fetch = (_input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(init?.method === 'POST' ? json({ code: 'CODE' }) : json({ message: 'Not found' }, 404))
    const invitation = await invite({ controls: 'snes', offer: 'offer', title: 'A game' })
    await assert.rejects(invitation.answer)
  })
})

await describe('making a lost connection again', async () => {
  const noMailbox = { code: 'together_no_restart', message: 'No such game to reconnect to' }
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  await it("leaves the host's offer and waits for the answer, asking again after a failed request", async () => {
    const asked: string[] = []
    const answers: (() => Response)[] = [
      () => json(null),
      () => {
        throw new TypeError('Load failed')
      },
      () => json({ answer: 'the answer' }),
    ]
    // oxlint-disable-next-line typescript/require-await -- a failed request is a rejection, as fetch's is
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
      asked.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`)
      if (init?.method === 'POST') {
        return json({ round: 3 })
      }
      const next = answers.shift()
      assert.ok(next, `unexpected request to ${url.pathname}`)
      return next()
    }
    assert.equal(await offerRestart({ offer: 'offer', token: 'tok', within: 10_000 }), 'the answer')
    // The offer's left once; its answer's asked for by its number
    assert.deepEqual(asked, [
      'POST /api/v1/play_together/restarts/tok/offer',
      'GET /api/v1/play_together/restarts/tok/answer?round=3',
      'GET /api/v1/play_together/restarts/tok/answer?round=3',
      'GET /api/v1/play_together/restarts/tok/answer?round=3',
    ])
  })

  await it("doesn't take a failure of the server's own for the guest gone", async () => {
    const answers = [() => json({ message: 'Unknown error' }, 500), () => json({ answer: 'the answer' })]
    globalThis.fetch = (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Promise.resolve(json({ round: 1 }))
      }
      const next = answers.shift()
      assert.ok(next)
      return Promise.resolve(next())
    }
    assert.equal(await offerRestart({ offer: 'offer', token: 'tok', within: 10_000 }), 'the answer')
  })

  await it('says the guest has gone once their mailbox is, and gives up on an answer that never comes', async () => {
    globalThis.fetch = (_input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(init?.method === 'POST' ? json({ round: 1 }) : json(noMailbox, 404))
    assert.equal(await offerRestart({ offer: 'offer', token: 'tok', within: 10_000 }), null)

    globalThis.fetch = (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(json({ round: 1 }))
        : new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
          })
    // Node doesn't wait for AbortSignal.timeout alone, which a browser does
    const keepAlive = setTimeout(noop, 1000)
    assert.equal(await offerRestart({ offer: 'offer', token: 'tok', within: 50 }), undefined)
    clearTimeout(keepAlive)
  })

  await it("answers each of the host's new offers once, and stops when the mailbox is gone", async () => {
    const offers: (() => Response)[] = [
      () => json({ offer: 'offer 1', round: 1 }),
      () => json(null),
      // Anything else that fails is tried again
      () => json({ message: 'Server error' }, 500),
      () => json({ offer: 'offer 2', round: 2 }),
      () => json(noMailbox, 404),
    ]
    const answered: string[] = []
    const asked: string[] = []
    globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
      if (init?.method === 'POST') {
        answered.push(`${url.search} ${String(init.body)}`)
        // The host has replaced offer 1 by the time it's answered: the next is waited for
        return Promise.resolve(
          url.search === '?round=1'
            ? json({ code: 'together_old_offer', message: 'The host has sent a newer offer' }, 409)
            : json(true),
        )
      }
      asked.push(url.search)
      const next = offers.shift()
      assert.ok(next, 'asked for an offer after the mailbox was gone')
      return Promise.resolve(next())
    }
    const last = await answerRestarts({
      answer: (offer) => Promise.resolve(`answer to ${offer}`),
      signal: new AbortController().signal,
      token: 'tok',
    })
    assert.equal(last, 2)
    assert.deepEqual(asked, ['?after=0', '?after=1', '?after=1', '?after=1', '?after=2'])
    assert.deepEqual(answered, ['?round=1 {"answer":"answer to offer 1"}', '?round=2 {"answer":"answer to offer 2"}'])
  })

  await it('says whether the mailbox is still there, or nothing when the server can’t say', async () => {
    globalThis.fetch = () => Promise.resolve(json(true))
    assert.equal(await hasRestart('tok'), true)
    globalThis.fetch = () => Promise.resolve(json(noMailbox, 404))
    assert.equal(await hasRestart('tok'), false)
    globalThis.fetch = () => Promise.resolve(json({ message: 'Unknown error' }, 500))
    assert.equal(await hasRestart('tok'), undefined)
    globalThis.fetch = () => Promise.reject(new TypeError('Load failed'))
    assert.equal(await hasRestart('tok'), undefined)
  })

  await it('says whether the server was told the mailbox can go', async () => {
    globalThis.fetch = () => Promise.resolve(json(null))
    assert.equal(await closeRestart('tok'), true)
    globalThis.fetch = () => Promise.reject(new TypeError('Load failed'))
    assert.equal(await closeRestart('tok'), false)
  })
})
