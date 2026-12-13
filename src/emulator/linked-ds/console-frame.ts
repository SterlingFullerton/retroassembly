import { Nostalgist } from 'nostalgist'
// First, so the emulator's sound is tracked as it starts, for a friend's connection to take (see audio.ts)
import { applyVolume, countAudioContexts, pauseOutright, readLinkedGameSave, setHostSeat } from '../adapter.ts'
import { announceDraw } from '../draw-watch.ts'
import { hostGame } from '../play-together.ts'
import { giveThreadsPicturePorts, threadPictureScript } from '../thread-picture.ts'
import { getLinkedKindOfCore } from './kinds.ts'
import { type ConsoleFrameMessage, type FrameReply, getNetpacket, type LinkedModuleOptions } from './protocol.ts'
import { canRelay, type PacketRelay, startPacketRelay } from './relay.ts'
import { isBlankSave, isSameSave, openSaveLink, type SaveLink, type SaveMessage } from './save-link.ts'

// One console of a linked game (a DS's, or a Game Boy's), after the host's: the script of the page a frame of the game's page shows, on an
// origin of its own (see server/internal/web/console_frame.html). The game's page sends it everything (the emulator,
// the game, its settings) and a port its packets go out and come in by; it needs nothing of its own, and no session.
// A friend playing this console connects to it here, as a guest of Play together: the page passes the connection's
// offer and answer between this frame and Play together's listing, and the picture, sound and controls go straight
// between this console and the friend. So does the console's save, which is the friend's: their browser sends the one
// it starts from, and keeps the console's in their account (see save-link.ts). The host's page never has it

type StartMessage = Extract<ConsoleFrameMessage, { type: 'console-frame:start' }>

let game: { message: StartMessage; port: MessagePort } | undefined
let nostalgist: Nostalgist | undefined
let netpacket: ReturnType<typeof getNetpacket> | undefined
let queue: LinkedModuleOptions['netpacketQueue'] = []
let paused = false
// Whether the console was started for a friend who hasn't connected yet: it stands still until they do, as it's restarted
// from their save then anyway, and running it in the meantime only slows the consoles that are being played
let waiting = false
let guest: ReturnType<typeof hostGame> | undefined
let saveLink: SaveLink | undefined
// Whether the friend's account keeps this console's save, and the last one sent to them
let keep = false
let sentSave: Uint8Array | undefined
let watchSave: ReturnType<typeof setInterval> | undefined

// How long a friend who's connected has to send the save the console starts from: one that doesn't, plays from blank
const startSaveWithin = 8000
// How often the console's save is read while a friend plays it. One that changed is sent once it reads the same twice
// running: a game writes its save over several frames, and one read part-way through isn't a save to keep
const saveEvery = 2500
// The save as last read, sent or not
let seenSave: Uint8Array | undefined
// Where the threaded emulator's own script and its sound's are, when this console runs it: in a frame that's isolated,
// which the game's page being isolated and letting it be makes it (see LinkedKind.threadedFiles). They're kept for the
// console's every start
let threaded: { audioWorklet?: string; script: string } | undefined
// The worker that passes the threaded emulator's packets, where the browser can run one: it has the page's port then
let relay: PacketRelay | undefined

function reply(message: FrameReply) {
  parent.postMessage(message, '*')
}

/** Starts the game, from `save` when there is one. Its canvas takes the last one's place */
/** Asks `done` every 50 ms until it says yes, `tries` times at most */
async function retry(done: () => unknown, tries: number) {
  for (let left = tries; left > 0 && !done(); left -= 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 50)
    })
  }
}

async function launch(save?: Uint8Array) {
  if (!game) {
    return
  }
  const { message, port } = game
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  document.body.append(canvas)
  queue = []
  relay?.detach()
  // On a thread of its own where the browser lets it have one: the consoles a page runs then don't share one thread
  const core = threaded ? message.threadedCore : undefined
  // Its own frames, run as soon as it can: they wait for the host's packets, so the host sets the pace
  const moduleOptions: LinkedModuleOptions = {
    ...(threaded && { audioWorkletScript: threaded.audioWorklet, mainScriptUrlOrBlob: threaded.script }),
    framePacing: 'free',
    netpacketEager: getLinkedKindOfCore(message.coreName)?.eager,
    netpacketQueue: queue,
    // A threaded emulator draws where this page can't see it draw: it says when it has, for where its picture is on
    // the canvas to be told to a friend (see game-picture.ts). The picture itself its thread hands over (see
    // thread-picture.ts)
    onFrameShown: () => announceDraw(canvas),
    onNetpacket(bytes, to) {
      // Not with a worker passing the packets: the port is its
      if (!relay) {
        port.postMessage({ bytes, to }, [bytes.buffer])
      }
    },
  }
  const sounds = countAudioContexts()
  // Said for the page as well: the emulator is built as a module, whose Module Nostalgist's pacing can't reach
  Reflect.set(globalThis, 'nostalgistFramePacing', 'free')
  const launched = await Nostalgist.launch({
    bios: message.bios.map(({ content, fileName }) => ({ fileContent: content, fileName })),
    core: message.coreName,
    element: canvas,
    emscriptenModule: moduleOptions,
    resolveCoreJs: () => (core ?? message.core).js,
    resolveCoreWasm: () => (core ?? message.core).wasm,
    respondToGlobalEvents: false,
    // On a thread of its own the emulator would wait for the frame's every repaint, and a browser repaints a frame
    // nobody sees only now and then: it runs to its sound's clock instead, and to the host's packets. Nor does it
    // read commands from its input, which from a thread is a question put to the frame's own thread every frame, and
    // waits for it: in a browser that runs the frame on the game page's thread (Firefox, for a console on the page's
    // site), that's a wait for the host's console each frame, long enough to lose the link. Commands reach it by name.
    // Paused, with no repaint and no sound to wait for, it draws its still picture again as fast as the fast-forward
    // speed allows, which is 10 times the game's: 480 drawings a second and more of a core than it takes to play. A
    // linked console is never fast-forwarded, so that speed is the game's own here, and a paused one draws 60
    retroarchConfig: core
      ? { ...message.retroarchConfig, fastforward_ratio: 1, stdin_cmd_enable: false, video_vsync: false }
      : message.retroarchConfig,
    retroarchCoreConfig: message.retroarchCoreConfig,
    rom: { fileContent: message.rom.content, fileName: message.rom.fileName },
    // melonDS DS reads the DS save the frontend gives it as RetroArch's .srm: the plain save, as melonDS keeps it
    sram: save ? new Blob([new Uint8Array(save)]) : undefined,
  })
  nostalgist = launched
  // Paused and resumed by saying which, as the host's game is. A pause that only flips is lost on a console that's just
  // started, as one is when its friend joins a paused game, and every one after then lands the wrong way round: it runs
  // while the game's paused and stands still while it's played
  pauseOutright(launched)
  const link = getNetpacket(launched.getEmscriptenModule())
  netpacket = link
  // Before the link starts, so no packet of it goes by this thread
  const queues = relay && link.queues()
  // An emulator on a thread of its own is still loading the game there when it's said to have started, and its link
  // can't start until it has: asked again until it does, unless the console has been started again meanwhile
  function current() {
    return nostalgist === launched
  }
  await retry(() => link.start(message.id) || !core || !current(), 200)
  if (queues && current()) {
    relay?.attach(queues)
  }
  if (core) {
    link.tellFrames(true)
    // Its sound opens a moment after its link can start, and a friend's connection moved to this game takes the sound
    // there is then: waited for, a few seconds at most, so it isn't the last game's or none
    await retry(() => countAudioContexts() !== sounds || !current(), 100)
  }
  if (paused || waiting) {
    launched.pause()
  }
}

async function start(message: StartMessage, port: MessagePort) {
  game = { message, port }
  if (message.threadedCore && globalThis.crossOriginIsolated) {
    const { audioWorklet, js } = message.threadedCore
    threaded = {
      audioWorklet: audioWorklet && URL.createObjectURL(audioWorklet),
      // With what has a thread hand its picture over, for a friend, put before it
      script: URL.createObjectURL(new Blob([threadPictureScript, js], { type: 'text/javascript' })),
    }
    giveThreadsPicturePorts(threaded.script)
  }
  // Heard by the friend playing it, not here: what they're sent is taken before the volume
  applyVolume({ level: 0, muted: true })
  if (threaded && canRelay()) {
    relay = startPacketRelay(port)
  } else {
    port.addEventListener('message', ({ data }: MessageEvent<{ bytes: Uint8Array; from: number }>) => {
      // Kept for the emulator to read until its link has started
      if (!netpacket?.receive(data.bytes, data.from)) {
        queue.push({ data: data.bytes, from: data.from })
      }
    })
    port.start()
  }
  await launch()
  setInterval(() => {
    if (netpacket) {
      reply({ frames: netpacket.frames(), type: 'console-frame:frames', waitMs: netpacket.waitMs() })
    }
  }, 1000)
}

/**
 * Starts the game again from the friend's save. Before the console is linked, so no other console sees it go: the page
 * links it once it's told the friend is here (see console-frame:guest-state). The friend's connection is moved to the
 * new game before the last one is shut down, as it lets go of the last one's controller
 */
async function restartWith(save: Uint8Array) {
  // One at a time: two at once would both start from the same last game, and only it would be shut down
  const before = restarts
  const { promise, resolve: done } = Promise.withResolvers<undefined>()
  restarts = promise
  try {
    await before
    await restartNow(save)
  } finally {
    done(undefined)
  }
}
let restarts: Promise<undefined> = Promise.resolve(undefined)

async function restartNow(save: Uint8Array) {
  const last = nostalgist
  if (!last) {
    return
  }
  const lastCanvas = last.getCanvas()
  await launch(save)
  if (nostalgist && nostalgist !== last) {
    setHostSeat(nostalgist, 1)
    await guest?.rebind(nostalgist)
  }
  try {
    last.exit({ removeCanvas: false })
  } catch {
    // Gone already
  }
  lastCanvas.remove()
}

/** Sends the friend the console's save, when it changed since the last one sent, or when they ask for it */
function sendSave(asked = false) {
  if (!keep || !nostalgist || !saveLink) {
    return
  }
  const content = readLinkedGameSave(nostalgist)
  if (!content) {
    return
  }
  // Asked for, as the friend leaves, it's sent as it is; otherwise only once it has settled
  const settled = isSameSave(content, seenSave)
  seenSave = content
  if (isBlankSave(content) || (!asked && (!settled || isSameSave(content, sentSave)))) {
    return
  }
  if (saveLink?.send({ content, kind: 'save' })) {
    sentSave = content
  }
}

// How often a console that should stand still is checked for frames it still runs
const stillEvery = 500
// Its frame count when last checked, while it should stand still
let stillFrames: number | undefined

/**
 * Holds the console still while the game is paused or it waits for its friend. An emulator on a thread of its own that's
 * still loading the game when it's paused misses the pause, and then runs at full speed for nobody, taking the host's
 * computer from the consoles being played: one whose frames still count up is paused again
 */
function checkStill() {
  if (!(paused || waiting) || !netpacket) {
    stillFrames = undefined
    return
  }
  const frames = netpacket.frames()
  if (stillFrames !== undefined && frames !== stillFrames) {
    nostalgist?.pause()
  }
  stillFrames = frames
}
setInterval(checkStill, stillEvery)

/**
 * Pauses the console again if the game is paused: one that's only just started, as a friend's is when they join, can
 * miss the pause it was started with. Said again shortly after, for the same reason
 */
function holdPause() {
  pauseIfPaused()
  setTimeout(pauseIfPaused, 300)
  setTimeout(pauseIfPaused, 1000)
}

function pauseIfPaused() {
  if (paused || waiting) {
    nostalgist?.pause()
  }
}

/** The save the friend's browser sends as they connect, or none for a blank one, or after a while without one */
let startSave: Promise<Extract<SaveMessage, { kind: 'start' }> | undefined> = Promise.resolve(undefined)
let gotStartSave: ((message: Extract<SaveMessage, { kind: 'start' }>) => void) | undefined

function hearSave(message: SaveMessage) {
  if (message.kind === 'start') {
    gotStartSave?.(message)
  } else if (message.kind === 'want') {
    sendSave(true)
  }
}

// Counts the friends hosted: what's still to be done for one who's gone is left undone
let guestTurn = 0

async function guestArrived() {
  const turn = guestTurn
  waiting = false
  const timeout = new Promise<undefined>((resolve) => {
    setTimeout(resolve, startSaveWithin)
  })
  const told = await Promise.race([startSave, timeout])
  if (turn !== guestTurn) {
    return
  }
  keep = Boolean(told?.keep)
  sentSave = told?.content
  if (told?.content) {
    try {
      await restartWith(told.content)
    } catch (error) {
      reply({ message: String(error), type: 'console-frame:failed' })
      return
    }
    if (turn !== guestTurn) {
      return
    }
  }
  clearInterval(watchSave)
  watchSave = setInterval(() => sendSave(), saveEvery)
  if (!paused) {
    nostalgist?.resume()
  }
  holdPause()
  reply({ connected: true, type: 'console-frame:guest-state' })
}

// The friend's answer to the console's new offer, waited for as their connection was lost (see HostOptions.restart)
let answerRestart: ((answer: string | null | undefined) => void) | undefined
// Whether the friend's still there, waited for as they've not been heard from (see HostOptions.stillThere)
let answerStillThere: ((there: boolean | undefined) => void) | undefined

/** A connection for a friend to play this console over, as its first player: its offer goes back to the page */
async function hostGuest(message: Extract<ConsoleFrameMessage, { type: 'console-frame:guest' }>) {
  if (!nostalgist) {
    return
  }
  closeGuest()
  // The friend's controller is the console's first player: the seat a host would play from is moved out of the way,
  // as no one plays this console here
  setHostSeat(nostalgist, 1)
  startSave = new Promise((resolve) => {
    gotStartSave = resolve
  })
  guest = hostGame({
    canvas: nostalgist.getCanvas(),
    emulator: nostalgist,
    iceServers: message.iceServers,
    offThread: Boolean(threaded && game?.message.threadedCore),
    onAsk: (ask) => reply({ ask, type: 'console-frame:ask' }),
    onGuest(connected) {
      if (connected) {
        // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
        guestArrived()
      } else {
        clearInterval(watchSave)
        reply({ connected, type: 'console-frame:guest-state' })
      }
    },
    onSending: (target) => reply({ target, type: 'console-frame:sending' }),
    onStylus: touchScreen,
    places: 1,
    // Their console's place in the game, as the host's list has it
    playerShown: game ? game.message.id + 1 : undefined,
    reachableAt: message.reachableAt,
    async restart(offer) {
      // An answer still waited for from an earlier try won't come now
      answerRestart?.(undefined)
      return await new Promise<string | null | undefined>((resolve) => {
        answerRestart = resolve
        reply({ offer, type: 'console-frame:restart-offer' })
      })
    },
    async stillThere() {
      answerStillThere?.(undefined)
      return await new Promise<boolean | undefined>((resolve) => {
        answerStillThere = resolve
        reply({ type: 'console-frame:still-there' })
      })
    },
  })
  saveLink = openSaveLink(guest.connection, hearSave)
  waiting = true
  nostalgist.pause()
  reply({ offer: await guest.offer(), type: 'console-frame:offer' })
}

// Whether the friend's stylus was down when last heard
let stylusDown = false

/**
 * Puts the friend's stylus on the console's touch screen: where it is across the picture, as the pointer RetroArch reads
 * from its canvas. The picture fills the canvas, both screens, so a share of one is a share of the other
 */
function touchScreen({ down, x, y }: { down: boolean; x: number; y: number }) {
  const canvas = nostalgist?.getCanvas()
  if (!canvas) {
    return
  }
  const box = canvas.getBoundingClientRect()
  const at = {
    bubbles: true,
    button: 0,
    buttons: down ? 1 : 0,
    cancelable: true,
    clientX: box.left + x * box.width,
    clientY: box.top + y * box.height,
  }
  canvas.dispatchEvent(new MouseEvent('mousemove', at))
  if (down !== stylusDown) {
    stylusDown = down
    canvas.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', at))
  }
}

function closeGuest() {
  guestTurn += 1
  answerRestart?.(undefined)
  answerRestart = undefined
  answerStillThere?.(undefined)
  answerStillThere = undefined
  // A stylus held as the friend left is lifted
  if (stylusDown) {
    touchScreen({ down: false, x: 0.5, y: 0.75 })
  }
  clearInterval(watchSave)
  saveLink?.close()
  saveLink = undefined
  guest?.close()
  guest = undefined
  keep = false
  sentSave = undefined
  seenSave = undefined
}

/** Lets the friend go: with the console's last save first, which their browser keeps */
async function letGuestGo() {
  sendSave()
  await saveLink?.drained()
  closeGuest()
  reply({ type: 'console-frame:guest-closed' })
}

addEventListener('message', async (event: MessageEvent<ConsoleFrameMessage>) => {
  if (event.source !== parent) {
    return
  }
  const message = event.data
  switch (message?.type) {
    case 'console-frame:answer':
      await guest?.accept(message.answer)
      break
    case 'console-frame:guest':
      await hostGuest(message)
      break
    case 'console-frame:guest-close':
      await letGuestGo()
      break
    case 'console-frame:restart-answer': {
      const answer = answerRestart
      answerRestart = undefined
      answer?.(message.answer)
      break
    }
    case 'console-frame:still-there-answer': {
      const answer = answerStillThere
      answerStillThere = undefined
      answer?.(message.there)
      break
    }
    case 'console-frame:shared-pause':
      guest?.tellPause(message.pause)
      break
    case 'console-frame:input':
      if (message.down) {
        nostalgist?.pressDown(message.button)
      } else {
        nostalgist?.pressUp(message.button)
      }
      break
    case 'console-frame:limit-sending':
      // oxlint-disable-next-line typescript/no-floating-promises -- the browser sends it its own way if it won't take it
      guest?.limitSending(message.cap)
      break
    case 'console-frame:pause':
      paused = true
      nostalgist?.pause()
      break
    case 'console-frame:resume':
      paused = false
      if (!waiting) {
        nostalgist?.resume()
      }
      break
    case 'console-frame:start': {
      const [port] = event.ports
      if (game || !port) {
        return
      }
      try {
        await start(message, port)
        reply({ type: 'console-frame:started' })
      } catch (error) {
        reply({ message: String(error), type: 'console-frame:failed' })
      }
      break
    }
  }
})

// The console's emulator and its friend's connection, to be looked at from the browser's console on the dev server
if (import.meta.env.DEV) {
  Reflect.set(globalThis, 'linkedConsole', () => nostalgist)
  Reflect.set(globalThis, 'linkedGuest', () => guest)
}

reply({ type: 'console-frame:loaded' })
