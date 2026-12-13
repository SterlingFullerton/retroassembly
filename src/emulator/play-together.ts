import type { Nostalgist } from 'nostalgist'
import { attachPlayerGamepad, captureGameAudio, type EmulatorGamepad } from './adapter.ts'
import { type PictureArea, watchGamePicture } from './game-picture.ts'
import { copyGamePicture, copyThreadPicture } from './picture-copy.ts'

// Playing a game together across a network, as if on one couch. One player's browser, the host's, runs the game and
// sends its picture and sound to the other's, the guest's, which sends back what its controller is doing. The host
// hands that to the emulator as one more controller, so the game sees a second player and knows nothing of the network.
//
// The two browsers talk straight to each other. To find each other they swap two pieces of text, an offer and an
// answer, which this file makes and reads; getting them from one browser to the other is someone else's job.

export const padButtonCount = 17
const padAxisCount = 4
/** Three bytes of buttons, a bit each, then a byte for each axis */
export const padStateSize = 3 + padAxisCount

type PadState = Pick<EmulatorGamepad, 'axes' | 'buttons'>

/** A controller's buttons and sticks as a few bytes, small enough to send every time they change */
export function encodePadState(
  pad: {
    axes: readonly number[]
    buttons: readonly { pressed: boolean }[]
  },
  stylus?: Stylus,
  sequence?: number,
): Uint8Array<ArrayBuffer> {
  const size = stylus ? padStateSize + stylusSize : padStateSize
  const bytes = new Uint8Array(sequence === undefined ? size : size + 1)
  for (let index = 0; index < padButtonCount; index += 1) {
    if (pad.buttons[index]?.pressed) {
      bytes[Math.floor(index / 8)] += 2 ** (index % 8)
    }
  }
  for (let index = 0; index < padAxisCount; index += 1) {
    const value = Math.max(-1, Math.min(1, pad.axes[index] ?? 0))
    // A signed byte: -127 to 127, with 0 the stick at rest
    bytes[3 + index] = (Math.round(value * 127) + 256) % 256
  }
  if (stylus) {
    // Where it is across the picture, 0 to 65535 each way, low byte first, then whether it's down
    const x = acrossPicture(stylus.x)
    const y = acrossPicture(stylus.y)
    bytes.set([x % 256, Math.floor(x / 256), y % 256, Math.floor(y / 256), stylus.down ? 1 : 0], padStateSize)
  }
  if (sequence !== undefined) {
    // Last, so what comes before it reads the same with or without it
    bytes[size] = sequence % 256
  }
  return bytes
}

/**
 * A stylus or pointer on the game's picture, for a DS's touch screen: where, each way a share of the picture from its
 * top left, and whether it's down. Sent after the controller, to a game on the server or to a friend's console of a
 * linked DS game
 */
export interface Stylus {
  down: boolean
  x: number
  y: number
}

const stylusSize = 5

/** A share of the picture, 0 to 1, as two bytes' worth */
function acrossPicture(share: number) {
  return Math.round(Math.max(0, Math.min(1, share)) * 65_535)
}

/** The stylus that follows the controller in `bytes`, when one does (see encodePadState) */
export function decodeStylus(bytes: Uint8Array): Stylus | undefined {
  if (bytes.length !== padStateSize + stylusSize) {
    return
  }
  const [xLow, xHigh, yLow, yHigh, down] = bytes.subarray(padStateSize)
  return { down: down === 1, x: (xLow + xHigh * 256) / 65_535, y: (yLow + yHigh * 256) / 65_535 }
}

/**
 * Sets `pad` to what `bytes` say, with or without a stylus after it. Bytes of any other length are someone else's, and
 * are ignored
 */
export function decodePadState(bytes: Uint8Array, pad: PadState) {
  if (bytes.length !== padStateSize && bytes.length !== padStateSize + stylusSize) {
    return false
  }
  for (let index = 0; index < padButtonCount; index += 1) {
    const pressed = Math.floor(bytes[Math.floor(index / 8)] / 2 ** (index % 8)) % 2 === 1
    pad.buttons[index] = { pressed, touched: pressed, value: pressed ? 1 : 0 }
  }
  for (let index = 0; index < padAxisCount; index += 1) {
    const byte = bytes[3 + index]
    pad.axes[index] = Math.max(-1, (byte > 127 ? byte - 256 : byte) / 127)
  }
  return true
}

// How long a controller's last state stands with nothing more heard. The guest says it again every 100 ms, so this long
// without a word means their page has stopped saying, and a button held then would stay held for as long as it's stopped
export const padExpiresAfter = 400

/**
 * Whether a message numbered `sequence` was sent after the one numbered `last`. The numbers are a byte that comes round
 * again, so it's after when it's within half a turn ahead
 */
export function isLaterPadState(sequence: number, last: number) {
  const ahead = (sequence - last + 256) % 256
  return ahead > 0 && ahead < 128
}

/**
 * Takes a guest's controller as it arrives and keeps `pad` to it, for the host. The messages come in any order and some
 * never come, so one numbered (see encodePadState) that was sent before the last one taken is passed over, rather than
 * pressing again a button since let go. And everything is let go once nothing has been heard for a while (see
 * padExpiresAfter): `expire()` is called often, with the time
 */
export function receivePadStates(pad: PadState, onStylus?: (stylus: Stylus) => void) {
  let lastAt: number | undefined
  let lastSequence: number | undefined
  let stylusDown: Stylus | undefined

  function letGo() {
    decodePadState(new Uint8Array(padStateSize), pad)
    if (stylusDown) {
      onStylus?.({ ...stylusDown, down: false })
      stylusDown = undefined
    }
    lastAt = undefined
    // Whatever comes next is taken: the guest may have started over
    lastSequence = undefined
  }

  return {
    expire(now: number) {
      if (lastAt !== undefined && now - lastAt > padExpiresAfter) {
        letGo()
      }
    },
    letGo,
    /** False for bytes that aren't a controller, or that were sent before the last ones taken */
    take(bytes: Uint8Array, now: number) {
      const numbered = bytes.length === padStateSize + 1 || bytes.length === padStateSize + stylusSize + 1
      const state = numbered ? bytes.subarray(0, -1) : bytes
      if (state.length !== padStateSize && state.length !== padStateSize + stylusSize) {
        return false
      }
      if (numbered) {
        const sequence = bytes.at(-1) ?? 0
        if (lastSequence !== undefined && !isLaterPadState(sequence, lastSequence)) {
          return false
        }
        lastSequence = sequence
      }
      decodePadState(state, pad)
      lastAt = now
      const stylus = decodeStylus(state)
      if (stylus) {
        stylusDown = stylus.down ? stylus : undefined
        onStylus?.(stylus)
      }
      return true
    },
  }
}

function createGuestGamepad(): EmulatorGamepad {
  return {
    axes: Array.from({ length: padAxisCount }, () => 0),
    buttons: Array.from({ length: padButtonCount }, () => ({ pressed: false, touched: false, value: 0 })),
    connected: true,
    id: 'RetroAssembly guest',
    index: 1,
    mapping: 'standard',
    timestamp: 0,
  }
}

// The channel the guest's controller travels on. Both ends open it under the same number, so it needs no arranging.
// What's sent is the controller as it is now, so a message lost is made up for by the next and never sent again. They
// arrive in any order: a guest of a person's game numbers them, so the host passes over one that's late (see
// receivePadStates). A game on the NAS takes them as they come
const inputChannel = { id: 0, label: 'input', options: { maxRetransmits: 0, negotiated: true, ordered: false } }

// The channel the host tells the guest on where the game's picture is in what's sent, and its shape. What's sent is
// usually the picture alone; where it's the host's whole canvas, with black around the picture, the guest shows the
// picture alone. It changes rarely, and every message must arrive, in order
const pictureChannel = { id: 1, label: 'picture', options: { negotiated: true, ordered: true } }

function isPictureArea(value: unknown): value is PictureArea {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['aspect', 'height', 'left', 'top', 'width'].every((side) => {
      const number: unknown = Reflect.get(value, side)
      return typeof number === 'number' && Number.isFinite(number) && number >= 0
    })
  )
}

// The channel a game on the NAS takes its players' pause menus on, and sends them its numbers on, once a second. A
// person's game has no such channel, so a guest only opens it for a game on the NAS
const commandChannel = { id: 2, label: 'commands', options: { negotiated: true, ordered: true } }

/** What a game on the NAS asks of its players' pause menus */
export type NASCommand = 'pause' | 'restart' | 'resume'

/**
 * Whether a person's game is paused, as its host tells everyone in it: running; paused, and by whom; or counting down
 * the seconds left before it runs again
 */
export type SharedPause =
  | { by?: string; state: 'paused' }
  | { seconds: number; state: 'resuming' }
  | { state: 'running' }

function isSharedPause(value: unknown): value is SharedPause {
  if (!value || typeof value !== 'object') {
    return false
  }
  const { by, seconds, state } = value as Record<string, unknown>
  return (
    state === 'running' ||
    (state === 'paused' && (by === undefined || typeof by === 'string')) ||
    (state === 'resuming' && typeof seconds === 'number' && seconds >= 0 && seconds <= 10)
  )
}

/** A game on the NAS's numbers, for the performance overlay: over the last second, times in milliseconds */
export interface NASNumbers {
  encodeAvg: number
  fps: number
  paused: boolean
  players: number
  runAvg: number
  runMax: number
}

function isNASNumbers(value: unknown): value is NASNumbers {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'fps') === 'number' &&
    typeof Reflect.get(value, 'paused') === 'boolean'
  )
}

// How long to wait for the browser to list the ways it can be reached. It usually takes a moment; what's found by then
// is what's offered
const gatheringTimeout = 3000

const hostCandidate =
  /^a=candidate:(?<foundation>\S+) (?<component>\d+) udp (?<priority>\d+) (?<address>\S+) (?<port>\d+) typ host(?<rest>.*)$/iu

/**
 * A connection's description with `address` added as a way to reach this browser. A browser lists the ways it can be
 * reached, but hides its own addresses from the page behind made-up names that only work on the same local network.
 * The server sees the address each browser reaches it from, over a VPN as much as at home, and two browsers that both
 * reach the server can usually reach each other there. So each way the browser lists is offered again at that address
 */
export function withReachableAddress(sdp: string, address: string) {
  if (!address) {
    return sdp
  }
  const lines = sdp.split('\r\n')
  const added = new Set<string>()
  const result: string[] = []
  for (const line of lines) {
    result.push(line)
    const candidate = hostCandidate.exec(line)?.groups
    if (candidate && candidate.address !== address) {
      const { component, foundation, port, priority, rest } = candidate
      const key = `${component} ${port}`
      const known = lines.some((other) => other.includes(` ${address} ${port} typ host`))
      if (!known && !added.has(key)) {
        added.add(key)
        // A foundation of its own: it's a different way in, though it leads to the same place
        result.push(`a=candidate:${foundation}9 ${component} udp ${priority} ${address} ${port} typ host${rest}`)
      }
    }
  }
  return result.join('\r\n')
}

/**
 * The connection's description once the browser has listed the ways it can be reached, as text to hand to the other
 * end, with `address` added to them when it's known
 */
async function describe(connection: RTCPeerConnection, address = '') {
  if (connection.iceGatheringState !== 'complete') {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, gatheringTimeout)
      function done() {
        clearTimeout(timer)
        connection.removeEventListener('icegatheringstatechange', check)
        resolve()
      }
      function check() {
        if (connection.iceGatheringState === 'complete') {
          done()
        }
      }
      connection.addEventListener('icegatheringstatechange', check)
    })
  }
  const description = connection.localDescription
  return JSON.stringify(description && { sdp: withReachableAddress(description.sdp, address), type: description.type })
}

/**
 * The connection's description once `describeWith` has set it, as describe() gives it, for a connection that's being
 * made anew: the browser lists the ways it can be reached again, and only that new list is waited for. The browser
 * says it's listing them only after the description is set, by which time it may still say it finished the last list
 */
async function describeAnew(connection: RTCPeerConnection, describeWith: () => Promise<void>, address = '') {
  const gathered = new Promise<void>((resolve) => {
    const timer = setTimeout(done, gatheringTimeout)
    function done() {
      clearTimeout(timer)
      connection.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    let started = false
    function check() {
      if (connection.iceGatheringState === 'gathering') {
        started = true
      } else if (connection.iceGatheringState === 'complete' && started) {
        done()
      }
    }
    connection.addEventListener('icegatheringstatechange', check)
  })
  await describeWith()
  await gathered
  const description = connection.localDescription
  return JSON.stringify(description && { sdp: withReachableAddress(description.sdp, address), type: description.type })
}

function parseDescription(text: string, type: 'answer' | 'offer'): RTCSessionDescriptionInit {
  const description: unknown = JSON.parse(text)
  if (
    !description ||
    typeof description !== 'object' ||
    !('type' in description) ||
    description.type !== type ||
    !('sdp' in description) ||
    typeof description.sdp !== 'string'
  ) {
    throw new Error(`Not ${type === 'offer' ? 'an offer' : 'an answer'}`)
  }
  return { sdp: description.sdp, type }
}

// The tallest picture sent. Games are drawn far larger than they are, to fill the screen; sending that would cost the
// host's time and the network's for nothing a guest would see
const tallestPicture = 720
// The shortest picture sent: one shorter is sent a whole number of times larger (see getCopySize)
const shortestPicture = 480
const pictureBitrate = 6_000_000
// What the picture is sent at from the start, in kilobits a second. Left to itself a browser starts low and works up,
// which showed a guest a blurred picture for its first 15 seconds. The guest is on the same network, or a VPN, where
// this is little; if it's too much the browser comes down from it within a second or two
const startingBitrate = 3000
// How long a guest is out of reach before the connection is made again (see restart in hostGame), how long between
// tries, how often the host looks, and how long the guest has to come back before they're let go, all in ms. The
// browser makes a connection again by itself after a drop of a few seconds; one that lasts longer, or a network
// that changed, needs making anew
const restartAfter = 10_000
const restartEvery = 10_000
const outCheckEvery = 1000
const restartWithin = 60_000
// How long a guest whose connection's up may go unheard from, though their page sends at least once a second even
// while hidden, before they're reached anew (see hostGame)
const quietFor = 5000
// How often the host looks at whether its guest is asking for parts of frames again, in ms; how many times running
// they must have before a whole frame's sent; and the shortest time between whole frames sent that way
const resendsCheckEvery = 250
// How the picture is kept as the network falls short (see choosePicture): its sharpness while the browser's estimate of
// what it can send stays at shortOfBitrate or more, and the encoder keeps up, else its smoothness. In bits a second,
// counts of the checks a second apart, and the share of the frames copied that the encoder has to keep up with
const pictureCheckEvery = 1000
const shortOfBitrate = 1_200_000
const plentyOfBitrate = 2_000_000
const shortFor = 2
const plentyFor = 5
const keptUpAt = 0.85
/** Checks kept smooth, the browser's estimate short, before the picture is tried sharp again */
const triedAfter = 20
/**
 * The estimate from which those checks count: just under what Firefox sends a small picture at, at most (500 kbit/s),
 * as it is when it's kept that picture small. Under it, the network is short of it, and tried sharp the picture froze
 * and came at 42 frames a second over a 500 kbit/s line, against 55 left as it was
 */
const triedFrom = 450_000
/** The most checks between tries: twice as many as the last each time a try fell short */
const triedAtMost = 320
/**
 * Checks after the picture's made sharp (a try, or the network plentiful) in which the estimate isn't looked at: the
 * browser's takes a few seconds to grow again. Chrome's fell from 2.3 Mbit/s to 845 kbit/s as it was made sharp over a
 * 3 Mbit/s line, and it was smooth again two seconds later, twice in three minutes
 */
const tryGrace = 3
/** The most checks with the network plentiful before it's sharp again: twice as many each time it fell short soon after */
const plentyAtMost = 80
/** Checks after a try in which falling short again counts as the try having failed */
const tryFailedWithin = 6
const resendsInARow = 2
const wholeFrameEvery = 3000
// A guest unheard from for this long has had a gap, as from a dropout, and is sent a whole frame if they go on asking
// for what they missed within the while after it (see hostGame). Longer than a hidden page's once a second
const gapFor = 2000
const wholeFrameAfterGap = 5000
// What the game's sound is sent at, at most, in bits a second: enough for stereo music to come through clean
const soundBitrate = 128_000

const pictureFormats = /^(?:av1|h264|vp8|vp9)$/iu

/**
 * A description with each video format in it marked to be sent at `kilobits` a second from the start. Only Chrome and
 * the browsers built on it read the mark, and others pass over it. It goes on the guest's answer before the host takes
 * it, as the host is the one sending
 */
export function withStartingBitrate(sdp: string, kilobits: number) {
  const lines = sdp.split('\r\n')
  const formats = new Set<string>()
  const described = new Set<string>()
  let video = false
  for (const line of lines) {
    if (line.startsWith('m=')) {
      video = line.startsWith('m=video')
    }
    const format = /^a=rtpmap:(?<type>\d+) (?<name>[^/]+)\//u.exec(line)?.groups
    if (video && format && pictureFormats.test(format.name)) {
      formats.add(format.type)
    }
    const parameters = /^a=fmtp:(?<type>\d+) /u.exec(line)?.groups
    if (video && parameters) {
      described.add(parameters.type)
    }
  }
  const mark = `x-google-start-bitrate=${kilobits}`
  const result: string[] = []
  video = false
  for (const line of lines) {
    if (line.startsWith('m=')) {
      video = line.startsWith('m=video')
    }
    const parameters = /^a=fmtp:(?<type>\d+) /u.exec(line)?.groups
    if (video && parameters && formats.has(parameters.type) && !line.includes('x-google-start-bitrate')) {
      result.push(`${line};${mark}`)
      continue
    }
    result.push(line)
    const format = /^a=rtpmap:(?<type>\d+) /u.exec(line)?.groups
    if (video && format && formats.has(format.type) && !described.has(format.type)) {
      result.push(`a=fmtp:${format.type} ${mark}`)
    }
  }
  return result.join('\r\n')
}

// What the game's sound is sent at: in stereo, as a game plays it, and at a rate for music rather than speech
const soundParameters = ['stereo=1', 'sprop-stereo=1', `maxaveragebitrate=${soundBitrate}`]

/**
 * A description with its Opus sound marked to be sent as a game's sound (soundParameters). The browser that answers
 * doesn't ask for stereo unless told to (Chrome doesn't), and its sender then sends mono at a rate meant for a voice,
 * about 32 kilobits a second: the music and effects come out flat and smeared. It goes on the guest's answer before the
 * host takes it, as the host is the one sending
 */
export function withGameSound(sdp: string) {
  const lines = sdp.split('\r\n')
  const opus = new Set<string>()
  let audio = false
  for (const line of lines) {
    if (line.startsWith('m=')) {
      audio = line.startsWith('m=audio')
    }
    const format = /^a=rtpmap:(?<type>\d+) opus\//iu.exec(line)?.groups
    if (audio && format) {
      opus.add(format.type)
    }
  }
  audio = false
  return lines
    .map((line) => {
      if (line.startsWith('m=')) {
        audio = line.startsWith('m=audio')
      }
      const parameters = /^a=fmtp:(?<type>\d+) /u.exec(line)?.groups
      if (!audio || !parameters || !opus.has(parameters.type)) {
        return line
      }
      const missing = soundParameters.filter((parameter) => !line.includes(`${parameter.split('=')[0]}=`))
      return missing.length > 0 ? `${line};${missing.join(';')}` : line
    })
    .join('\r\n')
}

/**
 * Has the sound sent with each packet carrying the one before it too, where the browser can (Chrome; Firefox can't),
 * so a packet lost on the way is made up from the next. The game's sound is music, which Opus codes in a way its own
 * mending of lost packets doesn't cover: with 5 in 100 packets lost, nearly as much of the sound was filled in by
 * guesswork, heard as crackling. It costs as much again of what the sound takes, which is little beside the picture
 */
function preferRedundantSound(connection: RTCPeerConnection, sender: RTCRtpSender) {
  const codecs = globalThis.RTCRtpSender?.getCapabilities?.('audio')?.codecs ?? []
  const redundant = codecs.filter((codec) => codec.mimeType.toLowerCase() === 'audio/red')
  const transceiver = connection.getTransceivers().find((each) => each.sender === sender)
  if (redundant.length === 0 || !transceiver?.setCodecPreferences) {
    return
  }
  try {
    transceiver.setCodecPreferences([
      ...redundant,
      ...codecs.filter((codec) => codec.mimeType.toLowerCase() !== 'audio/red'),
    ])
  } catch {
    // Sent as Opus alone, as it is anyway to a browser without it
  }
}

/**
 * What the browser gives up first when the network can't carry the picture: its sharpness, or its smoothness. Or its
 * smoothness kept with the picture no more than half as tall (`smaller`), after a try at it sharp fell short
 */
export type PictureKept = 'maintain-framerate' | 'maintain-resolution' | 'smaller'

/**
 * Says, once a second, what the picture keeps as the network falls short. It starts kept sharp: told to keep it smooth,
 * Firefox starts at a quarter of its size and takes 20 seconds or more to get to the whole of it, even with the network
 * to spare. Its sending is smooth instead once the browser's estimate of what it can send (`target`) is under
 * shortOfBitrate, or the encoder doesn't keep up with the frames it's given, two checks running: kept sharp on a
 * network that can't carry it, the picture is blocks, or comes a few frames a second. Sharp again after plentyFor
 * checks with plentyOfBitrate or more, and the encoder keeping up, if it was the network that was short. Not if it was
 * the encoder, with the network to spare: the browser sends a picture of a size at no more than a rate of its own
 * (Firefox 2.5 Mbit/s at a DS console's), its estimate stays there, and a busy scene was a few dozen frames a second
 * again each time it was sharp, every few seconds through a race. Kept smooth, the browser has it sharp itself when
 * it can. Except Firefox, once it had it small: 500 kbit/s at most at 384 lines or fewer, what it encodes at that is
 * poor, and it doesn't make it larger again, its estimate kept to that. A friend had 192×288 for the rest of a race
 * after 40 seconds of a short network, and in one of four 10-minute races with nothing short, after one busy scene. So
 * after triedAfter checks kept smooth with the estimate short but at that rate (triedFrom), it's tried sharp; falling
 * short again soon after, the next try waits twice as long. And the picture is sent half as tall till then: told only to
 * keep it smooth, the browser made it smaller a step at a time, and a try that fell short over a 1 Mbit/s line was 14
 * seconds of a few dozen frames a second. Half as tall (384 lines of a DS console's 768), Firefox sent it at 58 frames
 * a second over that line
 */
export function choosePicture() {
  let kept: PictureKept = 'maintain-resolution'
  let short = 0
  let plenty = 0
  let forGood = false
  let checks = 0
  let lackingFor = 0
  let wait = triedAfter
  let triedAt: number | undefined
  let sharpAt: number | undefined
  let plentyNeeded = plentyFor
  return ({ keptUp, target }: { keptUp?: number; target?: number }) => {
    checks += 1
    const sinceTry = triedAt === undefined ? Infinity : checks - triedAt
    const sinceSharp = sharpAt === undefined ? Infinity : checks - sharpAt
    const behind = keptUp !== undefined && keptUp < keptUpAt
    const lacking = target !== undefined && target < shortOfBitrate && sinceSharp > tryGrace
    short = behind || lacking ? short + 1 : 0
    plenty = !behind && target !== undefined && target >= plentyOfBitrate ? plenty + 1 : 0
    const smooth = kept !== 'maintain-resolution'
    lackingFor = smooth && lacking && target >= triedFrom ? lackingFor + 1 : 0
    if (kept === 'maintain-resolution' && short >= shortFor) {
      // A try that fell short says nothing of why it was smooth before: the estimate wasn't looked at at first
      if (sinceTry <= tryFailedWithin) {
        kept = 'smaller'
        wait = Math.min(triedAtMost, wait * 2)
      } else {
        kept = 'maintain-framerate'
        forGood = behind && !lacking
        if (sinceSharp <= tryFailedWithin) {
          plentyNeeded = Math.min(plentyAtMost, plentyNeeded * 2)
        }
      }
      triedAt = undefined
      sharpAt = undefined
    } else if (smooth && !forGood && plenty >= plentyNeeded) {
      kept = 'maintain-resolution'
      sharpAt = checks
      short = 0
    } else if (smooth && lackingFor >= wait) {
      kept = 'maintain-resolution'
      triedAt = checks
      sharpAt = checks
      short = 0
      lackingFor = 0
    }
    return kept
  }
}

/**
 * Has the picture sent no larger than a guest needs, keeping what `kept` says as the network falls short. `height` is
 * the height of the game's picture in what's sent, in pixels: the black around it doesn't count towards how sharp it is.
 * And sent at no more than `cap`, in bits a second, where there's one (see shareUpload)
 */
async function tunePicture(
  sender: RTCRtpSender,
  { cap, height, kept }: { cap?: number; height: number; kept: PictureKept },
) {
  const parameters = sender.getParameters()
  if (parameters.encodings.length === 0) {
    return
  }
  parameters.degradationPreference = kept === 'smaller' ? 'maintain-framerate' : kept
  for (const encoding of parameters.encodings) {
    encoding.maxBitrate = Math.min(pictureBitrate, cap ?? pictureBitrate)
    encoding.scaleResolutionDownBy = Math.max(1, height / tallestPicture) * (kept === 'smaller' ? 2 : 1)
  }
  try {
    await sender.setParameters(parameters)
  } catch {
    // A browser that won't take these settings sends the picture its own way
  }
}

export interface HostOptions {
  canvas: HTMLCanvasElement
  emulator: Nostalgist
  /** Services that tell a browser how it can be reached from outside its own network, where they're needed */
  iceServers?: RTCIceServer[]
  /**
   * Told when the guest arrives, with the player they play as (counting from 1; none when every controller's place is
   * taken), and when they leave or can't be reached at all
   */
  onGuest?: (connected: boolean, player?: number) => void
  /** How many guests the console has controllers for: the guest plays as player 2 up to this many plus one */
  places?: number
  /** The seats the host closed, by their place among the emulator's controllers, read as the guest arrives */
  closedPlaces?: () => ReadonlySet<number>
  /** Told when the guest asks for the game to be paused or resumed, from their menu */
  onAsk?: (ask: 'pause' | 'resume') => void
  /**
   * Told once a second what the browser estimates it can send the guest's picture at, in bits a second, while it's sent:
   * for the host's upload to be shared between guests (see shareUpload and limitSending)
   */
  onSending?: (target: number | undefined) => void
  /** Told where the guest's stylus is on the picture, where they send one: a DS console that's theirs alone */
  onStylus?: (stylus: Stylus) => void
  /**
   * The player the guest is told they are, counting from 1, when it isn't their controller's place on this emulator: a
   * linked console's only player is the game's second, third or fourth
   */
  playerShown?: number
  /** The address this browser reaches the server from, where the guest can probably reach it too */
  reachableAt?: string
  /**
   * Hands the guest a new offer for making the connection again, once it's lost, and gives back their answer; nothing
   * if none came; or null if the guest has gone for good, as one who joins again afresh has. Without it a lost
   * connection is the end of the guest's game
   */
  restart?: (offer: string) => Promise<string | null | undefined>
  /**
   * Whether the guest is still there to make the connection again with: false once they've gone for good, as one who
   * joins again afresh has; nothing if it can't be told. Asked of a guest not heard from for a while
   */
  stillThere?: () => Promise<boolean | undefined>
  /**
   * Whether the emulator draws on a thread of its own: its picture is copied from the frames that thread hands over,
   * not off its canvas, which from here is only a stand-in (see copyThreadPicture)
   */
  offThread?: boolean
}

/**
 * Shares the game on `canvas` with one guest: its picture and sound go to them, and their controller plays as the next
 * player. `offer()` is the text for the guest, and `accept()` takes the text they give back. `close()` ends it and takes
 * the guest's controller away
 */
export function hostGame(options: HostOptions) {
  const {
    iceServers = [],
    offThread = false,
    onAsk,
    onGuest,
    onSending,
    onStylus,
    places,
    playerShown,
    reachableAt,
  } = options
  // The game's emulator and canvas: another pair after the game restarts where it is (see rebind)
  let { canvas, emulator } = options
  const connection = new RTCPeerConnection({ iceServers })
  // The picture alone, copied off the canvas. Should the emulator draw where that can't be seen, the whole canvas is
  // sent instead, with where the picture is in it
  function takePicture() {
    const sizes = { shortest: shortestPicture, tallest: tallestPicture }
    return offThread ? copyThreadPicture(canvas, sizes) : copyGamePicture(canvas, sizes)
  }
  let copy = takePicture()
  let whole: MediaStream | undefined
  let sound = captureGameAudio()
  const senders: RTCRtpSender[] = []
  let soundSender: RTCRtpSender | undefined
  for (const track of copy.stream.getVideoTracks()) {
    // A game is all movement: frames are kept coming even when that costs sharpness
    track.contentHint = 'motion'
    senders.push(connection.addTrack(track, copy.stream))
  }
  // The sound travels apart from the picture. Sent together, the guest's browser holds each frame back to keep it in
  // step with the sound, which it buffers for 100 ms or so: the picture arrived in 10 and was shown 100 ms late. Out of
  // step by a few hundredths of a second is felt far less than late
  const soundStream = new MediaStream()
  for (const track of sound?.stream.getAudioTracks() ?? []) {
    soundSender = connection.addTrack(track, soundStream)
    preferRedundantSound(connection, soundSender)
  }

  const gamepad = createGuestGamepad()
  let detachGamepad: (() => void) | undefined
  // Whether the guest has arrived, and whether they've gone again: each is told once
  let joined = false
  let ended = false
  const channel = connection.createDataChannel(inputChannel.label, { ...inputChannel.options, id: inputChannel.id })
  channel.binaryType = 'arraybuffer'
  const padStates = receivePadStates(gamepad, onStylus)
  let lastHeard: number | undefined
  // When the guest was last heard from again after a gap, as on coming back from a dropout (see watchResends)
  let backAt = Number.NEGATIVE_INFINITY
  channel.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.data instanceof ArrayBuffer) {
      const now = performance.now()
      if (lastHeard !== undefined && now - lastHeard >= gapFor) {
        backAt = now
      }
      lastHeard = now
      padStates.take(new Uint8Array(event.data), now)
    }
  })
  // A guest whose page stops sending, with the connection still up, has their buttons let go. One not heard from for
  // longer is asked after: Firefox lets its end of a connection go some seconds after this end found it back, which
  // this end only finds out once that fails in turn, and a guest who's gone on to join again meanwhile isn't kept
  // waiting for the game to be listed again. Only asked after: made again in the middle of a dropout, the connection
  // fails on its way, and Firefox lets it go with it, when it would have come back by itself
  let askedAfter = Number.NEGATIVE_INFINITY
  const watchPad = setInterval(() => {
    const now = performance.now()
    padStates.expire(now)
    if (
      options.stillThere &&
      joined &&
      !ended &&
      lastHeard !== undefined &&
      now - lastHeard >= quietFor &&
      now - askedAfter >= quietFor
    ) {
      askedAfter = now
      // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
      askAfterGuest()
    }
  }, 100)
  async function askAfterGuest() {
    const there = await options.stillThere?.()
    if (there === false && !ended) {
      endGuest()
    }
  }

  // Told to the guest: which player they are, when they join and whenever the host moves them
  const controlChannel = connection.createDataChannel(commandChannel.label, {
    ...commandChannel.options,
    id: commandChannel.id,
  })
  function tellPlayer() {
    if (controlChannel.readyState === 'open') {
      controlChannel.send(JSON.stringify({ player: detachGamepad ? (playerShown ?? gamepad.index + 1) : null }))
    }
  }
  controlChannel.addEventListener('open', tellPlayer)
  // Told to the guest as the game ends here, or the page it's played in goes: Chromium doesn't close a connection as
  // its page goes, which the guest would otherwise take for the connection lost for a while, and wait to make again
  function tellEnded() {
    if (controlChannel.readyState === 'open') {
      controlChannel.send(JSON.stringify({ ended: true }))
    }
  }
  globalThis.addEventListener?.('pagehide', tellEnded)
  // Whether the game is paused, as last said: said again once the guest can hear it, as one who joins a paused game
  // is told before their channel has opened
  let lastPause: SharedPause | undefined
  controlChannel.addEventListener('open', () => {
    if (lastPause) {
      controlChannel.send(JSON.stringify({ pause: lastPause }))
    }
  })
  // The guest asking for a pause or to resume, which the host's game decides on for everyone
  controlChannel.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'string') {
      return
    }
    try {
      const { ask } = JSON.parse(event.data) as { ask?: unknown }
      if (ask === 'pause' || ask === 'resume') {
        onAsk?.(ask)
      }
    } catch {
      // Not an ask: ignored
    }
  })

  // Where the picture is, told to the guest once they're there and whenever it moves
  let area: PictureArea | undefined
  const areaChannel = connection.createDataChannel(pictureChannel.label, {
    ...pictureChannel.options,
    id: pictureChannel.id,
  })
  function tellArea() {
    if (area && areaChannel.readyState === 'open') {
      // The copy is the picture and nothing else; the whole canvas has it somewhere inside
      const told = whole ? area : { aspect: area.aspect, height: 1, left: 0, top: 0, width: 1 }
      areaChannel.send(JSON.stringify(told))
    }
  }
  areaChannel.addEventListener('open', tellArea)
  // A guest who leaves closes the channels at once; one whose network fails is noticed by the connection failing
  areaChannel.addEventListener('close', () => {
    if (joined) {
      endGuest()
    }
  })
  async function tune() {
    // The copy is already no taller than it needs to be. The whole canvas is sized by the picture in it, so a small
    // picture on a large canvas is still sent sharp
    const height = whole && area ? area.height * canvas.height : 0
    await Promise.all(senders.map((sender) => tunePicture(sender, { cap: sendingCap, height, kept: pictureKept })))
  }
  // What the picture's sent at most, while the host's upload is shared out between guests (see limitSending)
  let sendingCap: number | undefined
  let pictureKept: PictureKept = 'maintain-resolution'
  let nextPicture = choosePicture()
  let encodedBefore: number | undefined
  let copiedBefore = 0
  let watchPicture: ReturnType<typeof setInterval> | undefined
  /** Keeps the picture sharp while the network carries it, and smooth when it doesn't (see choosePicture) */
  async function checkPicture() {
    let target: number | undefined
    let encoded: number | undefined
    try {
      const reports = await connection.getStats()
      for (const report of reports.values() as IterableIterator<Record<string, unknown>>) {
        if (report.type === 'outbound-rtp' && report.kind === 'video') {
          if (typeof report.targetBitrate === 'number') {
            target = Math.max(target ?? 0, report.targetBitrate)
          }
          if (typeof report.framesEncoded === 'number') {
            encoded = (encoded ?? 0) + report.framesEncoded
          }
        }
      }
    } catch {
      return
    }
    // Against what was copied for it: the whole canvas, sent as it changes, isn't counted
    const copied = whole ? undefined : copy.copies
    const keptUp =
      copied !== undefined && encoded !== undefined && encodedBefore !== undefined && copied - copiedBefore >= 10
        ? (encoded - encodedBefore) / (copied - copiedBefore)
        : undefined
    encodedBefore = encoded
    copiedBefore = copied ?? 0
    onSending?.(target)
    const kept = nextPicture({ keptUp, target })
    if (kept !== pictureKept) {
      pictureKept = kept
      await tune()
    }
  }
  async function pictureFound(found: PictureArea) {
    area = found
    copy.setArea(found)
    tellArea()
    if (connection.connectionState === 'connected') {
      await tune()
    }
  }
  let stopWatchingPicture = watchGamePicture(canvas, pictureFound)

  // How long the game has to run, once the guest is there, drawing nothing the copy can see before the whole canvas is
  // sent. Time paused doesn't count: a paused game draws nothing
  const copyWithin = 2000
  const checkEvery = 250
  let runningFor = 0
  let checkCopy: ReturnType<typeof setInterval> | undefined
  async function checkCopying() {
    // A thread's stand-in canvas is never sent whole: asked for its picture, the browser may stop this thread for it
    if (whole || offThread || copy.copies > 0) {
      clearInterval(checkCopy)
      return
    }
    // Nor does time hidden: a hidden page isn't drawn, as when the host switches tabs to send the invite
    if (emulator.getStatus() === 'running' && document.visibilityState === 'visible') {
      runningFor += checkEvery
    }
    if (runningFor >= copyWithin) {
      clearInterval(checkCopy)
      await sendWholeCanvas()
    }
  }
  async function sendWholeCanvas() {
    if (whole || connection.connectionState !== 'connected') {
      return
    }
    // A frame each time the canvas changes: at a rate, Firefox sends fewer than it's told to (see copyPictures)
    whole = canvas.captureStream()
    const [track] = whole.getVideoTracks()
    if (track) {
      track.contentHint = 'motion'
      await Promise.all(senders.map((sender) => sender.replaceTrack(track)))
    }
    copy.stop()
    tellArea()
    await tune()
  }

  function endGuest() {
    if (ended) {
      return
    }
    ended = true
    detachGamepad?.()
    detachGamepad = undefined
    onGuest?.(false)
  }
  /**
   * Has the next frame sent whole, one the guest can show without any before it, whenever the guest has asked again and
   * again for parts of frames that never came: they're back from being out of reach, the frames sent meanwhile lost.
   * Left to itself the guest's browser asks for each missing part for a second (Firefox) or three (Chrome) before it
   * asks for a whole frame, and the picture stands still that long once they're back. Their connection may not even
   * say they were gone. A guest asking now and then, on a network that loses the odd packet, is sent the parts as usual
   */
  let resendsAsked = 0
  let askingFor = 0
  let lastWholeFrame = 0
  async function watchResends() {
    let count = 0
    try {
      const reports = await connection.getStats()
      for (const report of reports.values() as IterableIterator<Record<string, unknown>>) {
        if (report.type === 'outbound-rtp' && report.kind === 'video' && typeof report.nackCount === 'number') {
          count += report.nackCount
        }
      }
    } catch {
      return
    }
    askingFor = count > resendsAsked ? askingFor + 1 : 0
    resendsAsked = count
    const now = performance.now()
    // Only just after a gap: on a network that loses some packets all along, the guest asks for them all along, and a
    // whole frame every few seconds would only cost more of what's short
    if (askingFor >= resendsInARow && now - backAt <= wholeFrameAfterGap && now - lastWholeFrame > wholeFrameEvery) {
      lastWholeFrame = now
      askingFor = 0
      await sendWholeFrame()
    }
  }
  let watchResend: ReturnType<typeof setInterval> | undefined
  /** A picture that's stopped and started again starts with a whole frame */
  async function sendWholeFrame() {
    await Promise.all(
      senders.map(async (sender) => {
        try {
          for (const active of [false, true]) {
            const parameters = sender.getParameters()
            for (const encoding of parameters.encodings) {
              encoding.active = active
            }
            await sender.setParameters(parameters)
          }
        } catch {
          // A browser that won't take it sends the whole frame when the guest asks
        }
      }),
    )
  }
  /**
   * A guest out of reach for a while, whose network changed say, or went for longer than the browser waits, is
   * reached anew: the connection is made again over whatever networks the two are on now (see HostOptions.restart).
   * A guest who doesn't come back within a minute is let go, as one whose connection failed is without a way to make it
   * again
   */
  let outSince: number | undefined
  let watchOut: ReturnType<typeof setInterval> | undefined
  let restarting = false
  let lastRestart = 0
  async function checkOut() {
    if (ended || outSince === undefined) {
      clearInterval(watchOut)
      return
    }
    const now = performance.now()
    const failed = connection.connectionState === 'failed'
    if (options.restart ? now - outSince >= restartWithin : failed) {
      endGuest()
      return
    }
    if (!restarting && (failed || now - outSince >= restartAfter) && now - lastRestart >= restartEvery) {
      await restart()
    }
  }
  async function restart() {
    if (!options.restart) {
      return
    }
    restarting = true
    lastRestart = performance.now()
    try {
      const offer = await describeAnew(
        connection,
        async () => {
          connection.restartIce()
          await connection.setLocalDescription(await connection.createOffer({ iceRestart: true }))
        },
        reachableAt,
      )
      const answer = await options.restart(offer)
      if (answer === null) {
        endGuest()
        return
      }
      if (ended || connection.signalingState !== 'have-local-offer') {
        return
      }
      // With no answer the offer is taken back: the connection carries on as it was, and may come back by itself
      await (answer ? acceptAnswer(answer) : connection.setLocalDescription({ type: 'rollback' }))
    } catch {
      // Tried again while the guest's still out of reach
    } finally {
      restarting = false
    }
  }
  async function acceptAnswer(answer: string) {
    const { sdp, type } = parseDescription(answer, 'answer')
    await connection.setRemoteDescription({
      sdp: withGameSound(withStartingBitrate(sdp ?? '', startingBitrate)),
      type,
    })
  }
  function goneOut() {
    if (outSince === undefined) {
      outSince = performance.now()
      clearInterval(watchOut)
      // oxlint-disable-next-line typescript/no-misused-promises -- it answers for its own failures
      watchOut = setInterval(checkOut, outCheckEvery)
    }
  }

  async function handleState() {
    const state = connection.connectionState
    if (state === 'connected') {
      outSince = undefined
      clearInterval(watchOut)
    }
    if (state === 'connected' && !joined) {
      joined = true
      detachGamepad = attachPlayerGamepad(emulator, gamepad, { closed: options.closedPlaces?.(), last: places })
      onGuest?.(true, detachGamepad ? gamepad.index + 1 : undefined)
      tellPlayer()
      clearInterval(checkCopy)
      checkCopy = setInterval(checkCopying, checkEvery)
      clearInterval(watchResend)
      // oxlint-disable-next-line typescript/no-misused-promises -- it answers for its own failures
      watchResend = setInterval(watchResends, resendsCheckEvery)
      clearInterval(watchPicture)
      nextPicture = choosePicture()
      pictureKept = 'maintain-resolution'
      encodedBefore = undefined
      // oxlint-disable-next-line typescript/no-misused-promises -- it answers for its own failures
      watchPicture = setInterval(checkPicture, pictureCheckEvery)
      await tune()
    } else if (joined && (state === 'disconnected' || state === 'failed')) {
      // A guest whose network changes is out of reach for a moment and usually back within seconds, so the game goes
      // on. Their buttons are let go meanwhile, rather than held down until they're back
      padStates.letGo()
      goneOut()
      if (state === 'failed') {
        await checkOut()
      }
    } else if (state === 'failed' || state === 'closed') {
      // Gone for good, or never reached: a guest whose network can't reach this one gets as far as answering
      endGuest()
    }
  }
  connection.addEventListener('connectionstatechange', handleState)

  return {
    accept: acceptAnswer,
    close() {
      tellEnded()
      globalThis.removeEventListener?.('pagehide', tellEnded)
      ended = true
      connection.removeEventListener('connectionstatechange', handleState)
      clearInterval(watchOut)
      clearInterval(checkCopy)
      clearInterval(watchPad)
      clearInterval(watchResend)
      clearInterval(watchPicture)
      detachGamepad?.()
      detachGamepad = undefined
      stopWatchingPicture()
      channel.close()
      areaChannel.close()
      controlChannel.close()
      connection.close()
      sound?.stop()
      copy.stop()
      for (const track of whole?.getTracks() ?? []) {
        track.stop()
      }
    },
    connection,
    /**
     * Has the guest's picture sent at no more than `cap`, in bits a second, or at what the network carries with none:
     * the host's upload shared out between guests (see shareUpload)
     */
    async limitSending(cap: number | undefined) {
      if (cap === sendingCap) {
        return
      }
      sendingCap = cap
      if (!ended && connection.connectionState === 'connected') {
        await tune()
      }
    },
    async offer() {
      await connection.setLocalDescription(await connection.createOffer())
      return describe(connection, reachableAt)
    },
    /**
     * Carries the game on with `next`, the emulator the game restarted in where it was: its picture and sound are sent
     * in place of the last one's, over the same connection, and the guest's controller is the same player in it
     */
    async rebind(next: Nostalgist) {
      if (ended) {
        return
      }
      const player = detachGamepad ? gamepad.index : undefined
      detachGamepad?.()
      detachGamepad = undefined
      emulator = next
      canvas = next.getCanvas()
      stopWatchingPicture()
      copy.stop()
      for (const track of whole?.getTracks() ?? []) {
        track.stop()
      }
      whole = undefined
      copy = takePicture()
      const [track] = copy.stream.getVideoTracks()
      if (track) {
        track.contentHint = 'motion'
        await Promise.all(senders.map((sender) => sender.replaceTrack(track)))
      }
      stopWatchingPicture = watchGamePicture(canvas, pictureFound)
      sound?.stop()
      sound = captureGameAudio()
      const [soundTrack] = sound?.stream.getAudioTracks() ?? []
      await soundSender?.replaceTrack(soundTrack ?? null)
      if (player !== undefined) {
        detachGamepad = attachPlayerGamepad(next, gamepad, { last: places, wanted: player })
      }
      tellPlayer()
      // The copy is watched again, as when the guest first arrived
      runningFor = 0
      clearInterval(checkCopy)
      checkCopy = setInterval(checkCopying, checkEvery)
    },
    /**
     * Gives the guest's controller another player's place, `player` counting from 1, or takes it away for now with
     * none, as the host moves and swaps players. False when that place isn't free
     */
    setPlayer(player: number | undefined) {
      if (!joined || ended) {
        return false
      }
      detachGamepad?.()
      detachGamepad = undefined
      if (player !== undefined) {
        detachGamepad = attachPlayerGamepad(emulator, gamepad, { last: places, wanted: player - 1 })
        if (!detachGamepad) {
          return false
        }
      }
      tellPlayer()
      return true
    },
    /** Tells the guest whether the game is paused, by whom, or counting down to run again */
    tellPause(pause: SharedPause) {
      lastPause = pause
      if (controlChannel.readyState === 'open') {
        controlChannel.send(JSON.stringify({ pause }))
      }
    },
  }
}

export interface GuestOptions {
  /** Whether the host is a game on the NAS, which takes pause menu requests and sends its numbers */
  commands?: boolean
  iceServers?: RTCIceServer[]
  /** The host's offer */
  offer: string
  /**
   * Told the moment the host ends the game: `said` when the host said so, as it ends the game or its page goes, or else
   * as its channels close. A host that goes away without a word is noticed by the connection failing instead, which
   * takes a while longer
   */
  onEnd?: (said?: boolean) => void
  /** Told a game on the NAS's numbers, once a second */
  onNumbers?: (numbers: NASNumbers) => void
  /** Told where the game's picture is in what arrives, and again whenever it moves */
  onPicture?: (area: PictureArea) => void
  /** Told which player this end plays as, counting from 1, when the host says; none when it has no controller */
  onPlayer?: (player: number | null) => void
  /** Told whether a person's game is paused, by whom, or counting down to run again, as its host says */
  onPause?: (pause: SharedPause) => void
  /** Given the game's picture and sound once they arrive, to show and play */
  onStream: (stream: MediaStream) => void
  /** The address this browser reaches the server from, where the host can probably reach it too */
  reachableAt?: string
}

/**
 * Joins a game a host shares. `answer` is the text for the host; once they've taken it, the game arrives through
 * `onStream`. `sendPad()` tells the host what this end's controller is doing. `close()` leaves
 */
export async function joinGame({
  commands = false,
  iceServers = [],
  offer,
  onEnd,
  onNumbers,
  onPause,
  onPicture,
  onPlayer,
  onStream,
  reachableAt,
}: GuestOptions) {
  const connection = new RTCPeerConnection({ iceServers })
  // The picture and the sound arrive apart, so neither waits for the other, and are played together here
  const game = new MediaStream()
  connection.addEventListener('track', (event) => {
    // Shown the moment it arrives, not held back to smooth it out: late is worse than uneven in a game
    for (const receiver of connection.getReceivers()) {
      if ('jitterBufferTarget' in receiver) {
        receiver.jitterBufferTarget = 0
      }
    }
    if (!game.getTracks().includes(event.track)) {
      game.addTrack(event.track)
    }
    onStream(game)
  })
  const channel = connection.createDataChannel(inputChannel.label, { ...inputChannel.options, id: inputChannel.id })
  const areaChannel = connection.createDataChannel(pictureChannel.label, {
    ...pictureChannel.options,
    id: pictureChannel.id,
  })
  // A game on the NAS sends its numbers here, and takes commands; a person's game says which player this end is
  const commandsChannel = connection.createDataChannel(commandChannel.label, {
    ...commandChannel.options,
    id: commandChannel.id,
  })
  commandsChannel.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'string') {
      return
    }
    try {
      const message: unknown = JSON.parse(event.data)
      if (isNASNumbers(message)) {
        onNumbers?.(message)
      } else if (message && typeof message === 'object' && 'pause' in message && isSharedPause(message.pause)) {
        onPause?.(message.pause)
      } else if (message && typeof message === 'object' && 'player' in message) {
        const { player } = message
        onPlayer?.(typeof player === 'number' && Number.isInteger(player) && player > 0 ? player : null)
      } else if (!commands && message && typeof message === 'object' && 'ended' in message && message.ended === true) {
        onEnd?.(true)
      }
    } catch {
      // Neither: ignored
    }
  })
  let leaving = false
  areaChannel.addEventListener('close', () => {
    if (!leaving) {
      onEnd?.()
    }
  })
  areaChannel.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'string') {
      return
    }
    try {
      const area: unknown = JSON.parse(event.data)
      if (isPictureArea(area)) {
        onPicture?.(area)
      }
    } catch {
      // Not an area: ignored
    }
  })
  await connection.setRemoteDescription(parseDescription(offer, 'offer'))
  await connection.setLocalDescription(await connection.createAnswer())
  // The controller's messages to a person's game are numbered, so one that arrives late is told from the latest. A game
  // on the NAS reads the controller alone
  let sequence = 0

  return {
    answer: await describe(connection, reachableAt),
    /** The answer to the host's new offer, made as the connection's lost, for making it again */
    async answerRestart(restartOffer: string) {
      return await describeAnew(
        connection,
        async () => {
          await connection.setRemoteDescription(parseDescription(restartOffer, 'offer'))
          await connection.setLocalDescription(await connection.createAnswer())
        },
        reachableAt,
      )
    },
    /** Asks the host of a person's game to pause it or resume it for everyone */
    ask(what: 'pause' | 'resume') {
      if (!commands && commandsChannel.readyState === 'open') {
        commandsChannel.send(JSON.stringify({ ask: what }))
      }
    },
    close() {
      leaving = true
      channel.close()
      areaChannel.close()
      commandsChannel.close()
      connection.close()
    },
    connection,
    /** Asks a game on the NAS to pause, resume or restart; nothing for a person's game */
    sendCommand(command: NASCommand) {
      if (commands && commandsChannel.readyState === 'open') {
        commandsChannel.send(JSON.stringify({ do: command }))
      }
    },
    /** Sends the controller as it is now; dropped silently until the host is reached */
    sendPad(pad: Parameters<typeof encodePadState>[0], stylus?: Stylus) {
      if (channel.readyState === 'open') {
        sequence = (sequence + 1) % 256
        channel.send(encodePadState(pad, stylus, commands ? undefined : sequence))
      }
    },
  }
}
