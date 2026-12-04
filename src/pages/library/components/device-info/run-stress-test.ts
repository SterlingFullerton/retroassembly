import { delay } from 'es-toolkit'
import { Nostalgist } from 'nostalgist'
import { resolveConsole } from '#@/consoles/registry.ts'
import { ignorePageFullscreen, nudge, pauseOutright, startWithoutCamera } from '#@/emulator/adapter.ts'
import { getPictureLayout, watchGamePicture } from '#@/emulator/game-picture.ts'
import { acquireFrameWatch } from '#@/emulator/perf-monitor.ts'
import { type FrameSample, type FrameSummary, summarizeFrames } from '#@/emulator/perf.ts'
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
/** How often the frames so far are summed up while the test runs, and over how long */
const sampleEvery = 500
const sampleOver = 1000
/** How far back the recent frames go, for a graph of them */
const recentOver = 4000
const fadeIn = 400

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
  /** Told how the frames of the last second ran, and the frames of the last few seconds, every half a second while the test runs */
  onSample?: (summary: FrameSummary, recent: readonly FrameSample[]) => void
}

/** Runs the test, and says how it ran; throws if the console has no test, or its emulator won't start */
export async function runStressTest({
  bios,
  core,
  coreOptions,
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
    const stopShaping = watchGamePicture(canvas, (area) => {
      const layout = getPictureLayout(area)
      if (layout) {
        Object.assign(canvas.style, layout.video)
      }
      onShape?.(area.aspect)
    })
    signal?.addEventListener('abort', stopShaping, { once: true })
    const reveal = setTimeout(() => {
      canvas.style.opacity = '1'
    }, hiddenFor)
    signal?.addEventListener('abort', () => clearTimeout(reveal), { once: true })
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
