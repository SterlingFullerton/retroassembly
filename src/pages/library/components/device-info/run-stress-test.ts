import { delay } from 'es-toolkit'
import { Nostalgist } from 'nostalgist'
import { resolveConsole } from '#@/consoles/registry.ts'
import { ignorePageFullscreen, nudge, pauseOutright, startWithoutCamera } from '#@/emulator/adapter.ts'
import { getPictureLayout, type PictureArea, watchGamePicture } from '#@/emulator/game-picture.ts'
import { acquireFrameWatch } from '#@/emulator/perf-monitor.ts'
import { type FrameSample, type FrameSummary, summarizeFrames } from '#@/emulator/perf.ts'
import { measurePictureEdges, noEdges, type PictureEdges, trimPicture } from '#@/emulator/picture-edges.ts'
import { defaultRetroarchConfig } from '#@/emulator/retroarch-defaults.ts'
import { getStressTestUrl } from '#@/emulator/stress-tests.ts'
// Has Nostalgist fetch the emulators as the app's games do
import '#@/pages/library/utils/nostalgist.ts'

// Running one console's stress test on `canvas` for a few seconds, as its games run: the same emulator, with the
// options and shader this device would start a game with, and measured as auto-tuning measures play

/** How long the test settles before it's measured: the emulator starting, and its shaders getting ready */
const settleFor = 5000
/** How long it's measured */
const measureFor = 6000
/** How long the test is hidden as it starts, and how long it then takes to fade in */
const hiddenFor = 600
/** When the black at the picture's edges is first looked for, and how often again until the console's picture is up */
const measureEdgesAfter = 800
const measureEdgesEvery = 300
/** The longest a test is kept hidden for want of its picture's edges */
const hiddenAtMost = 4000
/** How often the frames so far are summed up while the test runs, and over how long */
const sampleEvery = 500
const sampleOver = 1000
/** How far back the recent frames go, for a graph of them */
const recentOver = 4000
const fadeIn = 400

/**
 * Keeps the canvas made larger and moved so the console's picture alone fills the stage, `place`d where the emulator
 * draws it and `trim`med of black at its edges, and tells `onShape` the shape it then has
 */
function fitPicture(canvas: HTMLCanvasElement, known: PictureEdges | undefined, onShape?: (aspect: number) => void) {
  let placed: PictureArea | undefined
  let edges: PictureEdges = known ?? noEdges
  function show() {
    if (!placed) {
      return
    }
    const trimmed = trimPicture(placed, edges)
    const layout = getPictureLayout(trimmed)
    if (layout) {
      Object.assign(canvas.style, layout.video)
    }
    onShape?.(trimmed.aspect)
  }
  return {
    area: () => placed,
    place(area: PictureArea) {
      placed = area
      show()
    },
    trim(found: PictureEdges) {
      edges = found
      show()
    },
  }
}

/**
 * Shows the canvas, faded in, once the test has started: trimmed of the black at its picture's edges as last time, or,
 * the first time, once that's found. Looks for the black until the console's picture is up, and tells `onEdges` what
 * it found. Returns what stops it
 */
function revealTrimmed({
  canvas,
  knownEdges,
  onEdges,
  picture,
}: {
  canvas: HTMLCanvasElement
  knownEdges?: PictureEdges
  onEdges?: (edges: PictureEdges) => void
  picture: ReturnType<typeof fitPicture>
}) {
  let stopped = false
  let measure: ReturnType<typeof setTimeout> | undefined
  function show() {
    canvas.style.opacity = '1'
  }
  const reveal = setTimeout(show, knownEdges ? hiddenFor : hiddenAtMost)
  async function lookForEdges() {
    const area = picture.area()
    const found = area ? await measurePictureEdges(canvas, area) : undefined
    if (stopped) {
      return
    }
    if (!found) {
      measure = setTimeout(lookForEdges, measureEdgesEvery)
      return
    }
    picture.trim(found)
    onEdges?.(found)
    if (!knownEdges) {
      clearTimeout(reveal)
      show()
    }
  }
  measure = setTimeout(lookForEdges, measureEdgesAfter)
  return () => {
    stopped = true
    clearTimeout(measure)
    clearTimeout(reveal)
  }
}

export interface StressTestRun {
  bios?: { fileContent: string; fileName: string }[]
  /** Where the test is shown: the emulator's canvas is put in it */
  stage: HTMLElement
  core: string
  coreOptions: Record<string, string>
  platform: string
  shader: string
  signal?: AbortSignal
  /** Told the shape of the console's picture, its width over its height, once it's drawn */
  onShape?: (aspect: number) => void
  /**
   * The black the emulator left at the edges of the console's picture last time, trimmed from the start; without it the
   * test stays hidden until it's found. Told what's found this time
   */
  edges?: PictureEdges
  onEdges?: (edges: PictureEdges) => void
  /** Told how the frames of the last second ran, and the frames of the last few seconds, every half a second while the test runs */
  onSample?: (summary: FrameSummary, recent: readonly FrameSample[]) => void
}

/** Runs the test, and says how it ran; throws if the console has no test, or its emulator won't start */
export async function runStressTest({
  bios,
  core,
  coreOptions,
  edges: knownEdges,
  onEdges,
  onSample,
  onShape,
  platform,
  shader,
  signal,
  stage,
}: StressTestRun): Promise<FrameSummary> {
  const url = getStressTestUrl(platform)
  if (!url) {
    throw new Error(`No stress test for ${platform}`)
  }
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`${response.status} ${url}`)
  }
  const rom = await response.blob()
  const launch = resolveConsole(platform, core).launch ?? {}
  const emulator = await Nostalgist.prepare({
    bios,
    core,
    retroarchConfig: {
      ...defaultRetroarchConfig,
      // Paced by the clock, at 60 a second, whatever the screen's rate, as games are (see use-emulator)
      video_swap_interval: 1,
      ...(launch.audioLatency ? { audio_latency: launch.audioLatency } : {}),
      // Silent, yet with all the work of sound: the lowest volume, not mute, which could skip it. Every sample is still
      // made, resampled and played, too quietly to hear
      audio_volume: -80,
    },
    retroarchCoreConfig: coreOptions,
    rom: { fileContent: rom, fileName: url.slice(url.lastIndexOf('/') + 1) },
    shader,
  })
  try {
    // Started as a game is (see startGame in use-emulator)
    ignorePageFullscreen(emulator)
    await startWithoutCamera(emulator)
    pauseOutright(emulator)
    // Made by the emulator as a game's is, and styled once it's started, as the emulator styles it then; shown in the
    // stage rather than over the page
    const canvas = emulator.getCanvas()
    // Hidden while the console starts, then faded in: some emulators show a bright frame or two first, which would
    // flash between two dark tests
    Object.assign(canvas.style, {
      height: '100%',
      inset: 'auto',
      left: '0',
      opacity: '0',
      position: 'absolute',
      top: '0',
      transition: `opacity ${fadeIn}ms ease-in`,
      width: '100%',
    })
    stage.replaceChildren(canvas)
    // The picture's shape, so whoever shows it can give it a stage of that shape. And the canvas made larger and moved
    // so the picture alone fills the stage: on some browsers the canvas keeps the size it started at, and the emulator
    // draws the picture smaller within it, with black beside or below it (see getPictureLayout)
    // Black the emulator leaves at the edges of its own picture is trimmed too, once a frame shows how much there is
    const picture = fitPicture(canvas, knownEdges, onShape)
    const stopShaping = watchGamePicture(canvas, (area) => picture.place(area))
    signal?.addEventListener('abort', stopShaping, { once: true })
    // Shown once started, trimmed as last time; or, the first time, once the trim is known, so it never jumps
    const stopRevealing = revealTrimmed({ canvas, knownEdges, onEdges, picture })
    signal?.addEventListener('abort', stopRevealing, { once: true })
    if (launch.nudgeAfterStart) {
      // After its first frames, as a game's is: nudged at once, the N64's emulator doesn't start
      await delay(300)
      await nudge(emulator)
    }
    const { release, watch } = acquireFrameWatch(canvas)
    const sampling = setInterval(() => {
      const frames = watch.log.latest(sampleOver)
      if (frames.length > 1) {
        onSample?.(summarizeFrames(frames), watch.log.latest(recentOver))
      }
    }, sampleEvery)
    try {
      await delay(settleFor, { signal })
      watch.log.clear()
      await delay(measureFor, { signal })
      return summarizeFrames(watch.log.latest(measureFor))
    } finally {
      clearInterval(sampling)
      stopRevealing()
      release()
      stopShaping()
    }
  } finally {
    // Hidden before the emulator ends, as it may leave a bright last frame on show while the next test loads
    for (const element of stage.querySelectorAll('canvas')) {
      element.style.transition = 'none'
      element.style.opacity = '0'
    }
    try {
      emulator.exit()
    } catch {}
  }
}
