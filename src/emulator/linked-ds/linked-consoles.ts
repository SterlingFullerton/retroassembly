import { attemptAsync } from 'es-toolkit'
import type { Nostalgist } from 'nostalgist'
import type { HostOptions, SharedPause } from '../play-together.ts'
// eslint-disable-next-line import/default -- Vite's address of the built script, not the module's own export
import consoleFrameScript from './console-frame.ts?worker&url'
import { createLinkHub, type Deliver, hostId, type LinkHub } from './hub.ts'
import { getConsoleNickname, getLinkedRetroarchConfig, type LinkedKind } from './kinds.ts'
import { type ConsoleFrameMessage, type FrameReply, getNetpacket, type LinkedModuleOptions } from './protocol.ts'
import { pickConsole } from './seats.ts'

// A linked game on this page, a DS's or a Game Boy's (see kinds.ts): the host's own console runs here as any game does,
// with the console's linked emulator, and each other
// console in a frame on an origin of its own (see origins.ts), out of sight. Their packets pass through a hub here (see
// hub.ts). A console is started when a friend is invited to it and shut down when they leave, so no console runs
// unplayed. Pausing, resuming and exiting the host's game do the same to every console

interface LinkedGame {
  bios: { content: Blob; fileName: string }[]
  core: { js: Blob; wasm: Blob }
  rom: { content: Blob; fileName: string }
  /** The emulator built to run on a thread of its own, for the consoles in frames (see LinkedKind.threadedFiles) */
  threadedCore?: { audioWorklet?: Blob; js: Blob; wasm: Blob }
}

/** What a friend's console tells the page about their connection */
interface GuestListener {
  onAsk?: (ask: 'pause' | 'resume') => void
  onGuest: (connected: boolean) => void
  onOffer: (offer: string) => void
  /** Hands the friend a new offer, as their connection was lost, and gives back their answer, if one comes */
  onRestart?: (offer: string) => Promise<string | null | undefined>
  /** What the console's browser estimates it can send the friend's picture at, once a second */
  onSending?: (target: number | undefined) => void
  /** Whether the friend, not heard from for a while, is still there; nothing if it can't be told */
  onStillThere?: () => Promise<boolean | undefined>
}

interface ConsoleFrame {
  /** How packets reach the console once its game has started */
  deliver?: Deliver
  element: HTMLIFrameElement
  /** What holds the console's frame on the page, at half its size */
  preview: HTMLElement
  guest?: GuestListener
  origin: string
  ports: MessagePort[]
  started: Promise<void>
}

interface LinkedSession {
  /** How many consoles the game has, the host's among them */
  count: number
  /** Frames each console has run, by id, as last heard */
  frames: Map<number, number>
  hub: LinkHub
  /** Presses or lets go of a button of console `id`, the host's included */
  input: (id: number, button: string, down: boolean) => void
  /** Sends console `id` a message, once its frame is up */
  post: (id: number, message: ConsoleFrameMessage) => void
  /** Consoles running or starting, by id */
  running: () => Set<number>
  /** Starts console `id` in its frame, unless it runs already; done once its game has started */
  startConsole: (id: number) => Promise<void>
  stop: () => void
  /** Shuts console `id` down, and tells the host's console it left */
  stopConsole: (id: number) => void
  /** Lets the friend on console `id` go, once its save has gone to them; done then, or after a while regardless */
  letGo: (id: number) => Promise<void>
  /** Milliseconds each console has waited for the others' packets, by id, as last heard */
  waits: Map<number, number>
  /** Hears what console `id` says about its friend's connection, until it's shut down */
  watchGuest: (id: number, listener: GuestListener) => void
}

/** The linked game being played, to be driven and watched from the console on the dev server */
export function getLinkedSession() {
  return session
}

let session: LinkedSession | undefined
const listeners = new Set<() => void>()

function announce() {
  for (const listener of listeners) {
    listener()
  }
}

/** Whether a linked game is being played on this page */
export function isLinked() {
  return Boolean(session)
}

/** Calls `listener` as a linked game starts or ends, until the function it returns is called */
export function subscribeLinked(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * What the host's emulator is started with to be linked: its packets go to the hub of the linked game being started
 * then. Given before the game starts, when there's no hub yet; packets sent before there is are dropped, as a DS
 * dropping them would
 */
export function getHostModuleOptions(kind: LinkedKind) {
  const options: LinkedModuleOptions = {
    netpacketEager: kind.eager,
    netpacketQueue: [],
    onNetpacket(bytes, to) {
      session?.hub.route(hostId, bytes, to)
    },
  }
  return options
}

// How long a friend being let go has for their console's last save to reach them
const letGoWithin = 3000
// How long a console in the game can go without running a frame, as it says every second, before it's left out: a few
// seconds is a console that's stopped, not one that's slow
const quietAfter = 4000

// The other consoles are on the page, in view, so the browser keeps them running at full speed, but aren't seen: each is
// its friend's screen, and shown they'd cover the host's own
function makePreviews() {
  const container = document.createElement('div')
  container.dataset.linkedConsoles = ''
  container.setAttribute('aria-hidden', 'true')
  container.style.cssText =
    'position:fixed;right:12px;bottom:12px;z-index:5;display:flex;gap:8px;pointer-events:none;opacity:0'
  document.body.append(container)
  return container
}

/**
 * Links the host's console, which has just started, to `count` consoles in all, the others on `origins` in order. With
 * `upfront` every other console starts now; otherwise each starts as a friend is invited to it (see hostLinkedGuest).
 * Returns how to end them all, which exiting the host's game does
 */
export function startLinkedConsoles({
  count,
  game,
  host,
  kind,
  origins,
  retroarchConfig,
  upfront = false,
}: {
  count: number
  game: LinkedGame
  host: Nostalgist
  kind: LinkedKind
  origins: readonly string[]
  /** The settings every console shares, the controllers' among them; each is given its own nickname besides */
  retroarchConfig: Record<string, unknown>
  upfront?: boolean
}) {
  session?.stop()
  const hostLink = getNetpacket(host.getEmscriptenModule())
  const hub = createLinkHub({
    onJoin: (id) => hostLink.connected(id),
    onLeave: (id) => hostLink.disconnected(id),
  })
  const abortController = new AbortController()
  const frameCounts = new Map<number, number>()
  const waits = new Map<number, number>()
  // When each console in the game was last heard to have run more frames than before: it says how many every second.
  // And those left out of the game for going quiet, until they run on again (see leaveOutQuiet)
  const lastHeard = new Map<number, number>()
  const quiet = new Set<number>()
  const container = makePreviews()
  const frames = new Map<number, ConsoleFrame>()
  // Friends being let go, by console: told when they've been
  const lettingGo = new Map<number, () => void>()
  // Each console's game starting, by id, until it has
  const starting = new Map<number, { reject: (error: Error) => void; resolve: () => void }>()
  // A path on the console's own origin: its frame loads the script from there, as the same file this page has
  const script = new URL(consoleFrameScript, location.href)
  const scriptPath = `${script.pathname}${script.search}`

  // A console's emulator takes the keyboard as it starts, and the host's keys would go to it: what had the keyboard on
  // this page is given it back
  let lastFocus: Element | null = document.activeElement
  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (target instanceof Element && !(target instanceof HTMLIFrameElement)) {
        lastFocus = target
      }
    },
    { signal: abortController.signal },
  )
  function keepFocus() {
    const active = document.activeElement
    if (!(active instanceof HTMLIFrameElement) || ![...frames.values()].some((frame) => frame.element === active)) {
      return
    }
    active.blur()
    if (lastFocus instanceof HTMLElement && lastFocus.isConnected) {
      lastFocus.focus({ preventScroll: true })
    }
  }
  // The window hears it's lost the keyboard before the frame is the page's active element
  globalThis.addEventListener('blur', () => setTimeout(keepFocus, 0), { signal: abortController.signal })

  hub.join(hostId, (bytes, from) => hostLink.receive(bytes, from))
  hostLink.start(hostId)
  // The host's console is told only of consoles that are there: netpacket_start tells it of the second
  hostLink.disconnected(1)

  function post(id: number, message: ConsoleFrameMessage, transfer: Transferable[] = []) {
    const frame = frames.get(id)
    frame?.element.contentWindow?.postMessage(message, frame.origin, transfer)
  }

  function startGame(id: number) {
    const frame = frames.get(id)
    if (!frame) {
      return
    }
    // Started again, as a frame that's reloaded is: what it ran before is gone, the friend's connection with it. Its
    // last port is closed, and it's out of the game until it's back in the way it was first let in
    if (frame.ports.length > 0) {
      for (const port of frame.ports) {
        port.close()
      }
      frame.ports = []
      quiet.delete(id)
      if (!upfront) {
        hub.leave(id)
        frame.guest?.onGuest(false)
      }
    }
    const channel = new MessageChannel()
    frame.ports.push(channel.port1)
    channel.port1.addEventListener('message', ({ data }: MessageEvent<{ bytes: Uint8Array; to: number }>) => {
      if (hub.ids().includes(id)) {
        hub.route(id, data.bytes, data.to)
      }
    })
    channel.port1.start()
    frame.deliver = (bytes, from) => channel.port1.postMessage({ bytes, from }, [bytes.buffer])
    // A console waiting for a friend is left out of the game until they're there, as a DS out of range would be: the
    // host's console would otherwise count it among those it waits for, and wait in vain once one in the game leaves
    if (upfront) {
      hub.join(id, frame.deliver)
    }
    post(
      id,
      {
        bios: game.bios,
        core: game.core,
        coreName: kind.core,
        id,
        retroarchConfig: { ...retroarchConfig, ...getLinkedRetroarchConfig(id) },
        retroarchCoreConfig: kind.coreOptions,
        rom: game.rom,
        threadedCore: game.threadedCore,
        type: 'console-frame:start',
      },
      [channel.port2],
    )
  }

  function stopConsole(id: number) {
    const frame = frames.get(id)
    if (!frame) {
      return
    }
    frames.delete(id)
    starting.get(id)?.reject(new Error(`Console ${id + 1} was shut down`))
    starting.delete(id)
    hub.leave(id)
    quiet.delete(id)
    lastHeard.delete(id)
    for (const port of frame.ports) {
      port.close()
    }
    frame.preview.remove()
    frameCounts.delete(id)
    waits.delete(id)
  }

  function startConsole(id: number) {
    const running = frames.get(id)
    if (running) {
      return running.started
    }
    if (id < 1 || id >= count || id > origins.length) {
      return Promise.reject(new Error(`No console ${id + 1}`))
    }
    const element = document.createElement('iframe')
    const { origin } = new URL(origins[id - 1])
    element.src = `${origin}/console-frame`
    element.title = getConsoleNickname(id)
    // Isolated as this page is, when it is, so the console's emulator can run on a thread of its own
    element.allow = 'autoplay; cross-origin-isolated'
    // Nothing in it is for this page's keyboard or pointer: its friend plays it over their connection
    element.inert = true
    element.tabIndex = -1
    const { height, width } = kind.screen
    // The frame is the console's own size in device pixels, as the emulator draws as many pixels as its canvas covers and the
    // friend is sent what it draws; it's shown at half the console's size
    const pixelRatio = globalThis.devicePixelRatio || 1
    element.style.cssText = `position:absolute;left:0;top:0;width:${width / pixelRatio}px;height:${height / pixelRatio}px;border:0;transform-origin:0 0;transform:scale(${pixelRatio / 2})`
    const preview = document.createElement('div')
    preview.style.cssText = `position:relative;overflow:hidden;width:${width / 2}px;height:${height / 2}px;border:1px solid #fff4;border-radius:6px;background:#000;box-sizing:content-box`
    preview.append(element)
    const started = new Promise<void>((resolve, reject) => {
      starting.set(id, { reject, resolve })
    })
    // Waited for by whoever started it; a console shut down before it started has nothing more to say
    // oxlint-disable-next-line typescript/no-floating-promises -- the attempt swallows the rejection of a console nobody is left to await
    attemptAsync(() => started)
    frames.set(id, { element, origin, ports: [], preview, started })
    container.append(preview)
    return started
  }

  globalThis.addEventListener(
    'message',
    ({ data, origin, source }: MessageEvent<FrameReply>) => {
      const found = [...frames].find(([, frame]) => frame.element.contentWindow === source && frame.origin === origin)
      if (!found) {
        return
      }
      const [id, frame] = found
      switch (data?.type) {
        case 'console-frame:ask':
          frame.guest?.onAsk?.(data.ask)
          break
        case 'console-frame:failed':
          console.warn(`Linked console ${id + 1} couldn't start`, data.message)
          starting.get(id)?.reject(new Error(data.message))
          stopConsole(id)
          break
        case 'console-frame:frames':
          // Only frames run count: an emulator that's crashed in a frame that hasn't says the same number every time
          if (data.frames === frameCounts.get(id)) {
            break
          }
          frameCounts.set(id, data.frames)
          waits.set(id, data.waitMs)
          lastHeard.set(id, performance.now())
          // Back from going quiet: let into the game again
          if (quiet.delete(id) && frame.deliver) {
            console.warn(`Linked console ${id + 1} is answering again`)
            hub.join(id, frame.deliver)
          }
          break
        case 'console-frame:guest-closed':
          lettingGo.get(id)?.()
          break
        case 'console-frame:guest-state':
          if (data.connected && frame.deliver) {
            hub.join(id, frame.deliver)
          }
          frame.guest?.onGuest(data.connected)
          break
        case 'console-frame:loaded':
          startGame(id)
          break
        case 'console-frame:offer':
          frame.guest?.onOffer(data.offer)
          break
        case 'console-frame:restart-offer':
          // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
          passRestart(frame, data.offer, (answer) => post(id, { answer, type: 'console-frame:restart-answer' }))
          break
        case 'console-frame:sending':
          frame.guest?.onSending?.(data.target)
          break
        case 'console-frame:still-there':
          // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
          passStillThere(frame, (there) => post(id, { there, type: 'console-frame:still-there-answer' }))
          break
        case 'console-frame:ready':
          post(id, { script: scriptPath, type: 'console-frame:load' })
          break
        case 'console-frame:started':
          starting.get(id)?.resolve()
          starting.delete(id)
          // A game paused as the console started is paused there too
          if (host.getStatus() === 'paused') {
            post(id, { type: 'console-frame:pause' })
          }
          break
      }
    },
    { signal: abortController.signal },
  )

  // The host's game paused or running, as its menu, the page being hidden or anything else leaves it: every console
  // follows, rather than waiting on a host that doesn't answer
  let hostStatus = host.getStatus()
  const watch = setInterval(() => {
    frameCounts.set(hostId, hostLink.frames())
    waits.set(hostId, hostLink.waitMs())
    leaveOutQuiet()
    const status = host.getStatus()
    if (status === hostStatus) {
      return
    }
    hostStatus = status
    for (const id of frames.keys()) {
      if (status === 'paused') {
        post(id, { type: 'console-frame:pause' })
      } else if (status === 'running') {
        post(id, { type: 'console-frame:resume' })
      }
    }
  }, 200)

  /**
   * Leaves out of the game a console that's stopped running frames, or saying it has, as one whose emulator or frame
   * has crashed or hung: the host's emulator would otherwise wait for its packets every frame, and every console with it. Not
   * while the page is hidden, which slows the frames' timers, nor while the game's paused
   */
  function leaveOutQuiet() {
    const now = performance.now()
    if (document.visibilityState !== 'visible' || host.getStatus() !== 'running') {
      lastHeard.clear()
      return
    }
    for (const id of hub.ids()) {
      const heard = lastHeard.get(id)
      if (id === hostId || quiet.has(id)) {
        continue
      }
      if (heard === undefined) {
        lastHeard.set(id, now)
      } else if (now - heard > quietAfter) {
        console.warn(`Linked console ${id + 1} stopped answering: left out of the game until it does`)
        quiet.add(id)
        hub.leave(id)
      }
    }
  }

  function letGo(id: number) {
    if (!frames.get(id)?.guest) {
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      const timer = setTimeout(done, letGoWithin)
      function done() {
        clearTimeout(timer)
        lettingGo.delete(id)
        resolve()
      }
      lettingGo.set(id, done)
      post(id, { type: 'console-frame:guest-close' })
    })
  }

  function stop() {
    clearInterval(watch)
    abortController.abort()
    for (const id of frames.keys()) {
      stopConsole(id)
    }
    container.remove()
    if (session === current) {
      session = undefined
      announce()
    }
  }

  function input(id: number, button: string, down: boolean) {
    if (id === hostId) {
      if (down) {
        host.pressDown(button)
      } else {
        host.pressUp(button)
      }
      return
    }
    post(id, { button, down, type: 'console-frame:input' })
  }

  const current: LinkedSession = {
    count,
    frames: frameCounts,
    hub,
    input,
    letGo,
    post,
    running: () => new Set(frames.keys()),
    startConsole,
    stop,
    stopConsole,
    waits,
    watchGuest(id, listener) {
      const frame = frames.get(id)
      if (frame) {
        frame.guest = listener
      }
    },
  }
  session = current
  announce()
  if (upfront) {
    for (let id = 1; id < count; id += 1) {
      // oxlint-disable-next-line typescript/no-floating-promises -- one that can't start says so in the log
      startConsole(id)
    }
  }
  return stop
}

/** Ends the linked game being played, if one is: its other consoles are shut down with their frames */
export function stopLinkedConsoles() {
  session?.stop()
}

/**
 * Ends the linked game being played as its host leaves it: each friend is let go with their console's last save first
 * (see console-frame.ts), then every console is shut down
 */
export async function finishLinkedConsoles() {
  const ending = session
  if (!ending) {
    return
  }
  await Promise.all([...ending.running()].map((id) => ending.letGo(id)))
  ending.stop()
}

/** How many friends a linked game being played has room for, besides the host: none when none is being played */
export function getLinkedPlaces() {
  return session ? session.count - 1 : 0
}

/** A friend leaving, or let go: their console's last save goes to them first, then it's shut down */
async function letGoAndStop(linked: LinkedSession, id: number) {
  await linked.letGo(id)
  linked.stopConsole(id)
}

/** Hands a console's friend its new offer, and the console their answer: none if none comes, or they've gone */
async function passRestart(frame: ConsoleFrame, offer: string, reply: (answer?: string | null) => void) {
  const { guest } = frame
  let answer: string | null | undefined
  try {
    answer = await guest?.onRestart?.(offer)
  } catch {
    // None: the console tries again while the friend's still out of reach
  }
  if (frame.guest === guest) {
    reply(answer)
  }
}

/** Asks whether a console's friend is still there, and tells the console */
async function passStillThere(frame: ConsoleFrame, reply: (there?: boolean) => void) {
  const { guest } = frame
  let there: boolean | undefined
  try {
    there = await guest?.onStillThere?.()
  } catch {
    // Can't be told: asked again later
  }
  if (frame.guest === guest) {
    reply(there)
  }
}

/**
 * A friend's place in the linked game being played, for Play together to list and connect them to (see
 * play-together-session.ts): the next free console, started for them, whose frame makes the connection their picture,
 * sound and controls go over. The page only passes its offer and answer on. Closing it shuts the console down, and the
 * game goes on for the others
 */
export function hostLinkedGuest(options: HostOptions) {
  const linked = session
  if (!linked) {
    throw new Error('No linked game to join')
  }
  const id = pickConsole({
    closed: options.closedPlaces?.() ?? new Set(),
    count: linked.count,
    inUse: linked.running(),
  })
  if (id === undefined) {
    throw new Error('No console left to join')
  }
  let closed = false
  // Started now, so it's in use for anyone invited next
  const started = linked.startConsole(id)
  return {
    accept(answer: string) {
      linked.post(id, { answer, type: 'console-frame:answer' })
      return Promise.resolve()
    },
    // Done once the console is shut down and free for someone else (see play-together-session.ts)
    close() {
      if (closed) {
        return
      }
      closed = true
      return letGoAndStop(linked, id)
    },
    limitSending(cap: number | undefined) {
      linked.post(id, { cap, type: 'console-frame:limit-sending' })
      return Promise.resolve()
    },
    async offer() {
      await started
      return await new Promise<string>((resolve) => {
        linked.watchGuest(id, {
          onAsk: options.onAsk,
          onGuest: (connected) => options.onGuest?.(connected, connected ? id + 1 : undefined),
          onOffer: resolve,
          onRestart: options.restart,
          onSending: options.onSending,
          onStillThere: options.stillThere,
        })
        linked.post(id, {
          iceServers: options.iceServers ?? [],
          reachableAt: options.reachableAt ?? '',
          type: 'console-frame:guest',
        })
      })
    },
    // The host's game is never restarted in place while linked (see the pause menu): nothing to carry over
    rebind: () => Promise.resolve(),
    seat: id + 1,
    // A friend stays on their console: seats aren't swapped in a linked game
    setPlayer: (player: number | undefined) => player === id + 1,
    tellPause(pause: SharedPause) {
      linked.post(id, { pause, type: 'console-frame:shared-pause' })
    },
  }
}

// On the dev server, the linked game can be driven and watched from the browser's console: linkedSession()
if (import.meta.env.DEV && typeof globalThis.window === 'object') {
  Reflect.set(globalThis, 'linkedSession', getLinkedSession)
}
