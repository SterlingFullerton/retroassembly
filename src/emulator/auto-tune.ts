import type { FrameSummary } from './perf.ts'

// Recommended settings: what can help a game keep full speed on the device in hand. Each emulator has a list of
// settings that cost little to the eye, the least seen first. A console's speed test (see device-speed) finds how many
// of them this device needs and marks those as recommended; the player applies them, in the console's settings or the
// game's menu. Nothing is changed for the player

/** A step down: emulator options set, or the shader turned off */
export interface TuneStep {
  /** The emulator's options it sets, by name */
  coreOptions?: Record<string, string>
  /** Says what it did, as a key into the strings */
  label:
    | 'colorCopy'
    | 'cycles'
    | 'depthCopy'
    | 'effectsResolution'
    | 'frameskip'
    | 'readbacks'
    | 'resolution'
    | 'reverb'
    | 'shader'
    | 'splines'
  /** Turns off the shader */
  shaderOff?: boolean
}

// Each emulator's steps, the least seen first. The shader comes last for every emulator, and only when one is on
const ladders: Record<string, TuneStep[]> = {
  // The DS's resolution isn't a step: DeSmuME already draws at the console's own, 256x192, unless the player chose more
  desmume: [
    { coreOptions: { desmume_frameskip: '1' }, label: 'frameskip' },
    { coreOptions: { desmume_advanced_timing: 'disabled' }, label: 'cycles' },
  ],
  desmume2015: [{ coreOptions: { desmume_frameskip: '1' }, label: 'frameskip' }],
  // Frames skipped only while the emulator falls behind, for the arcade's and the 16- and 32-bit consoles' emulators
  fbneo: [{ coreOptions: { 'fbneo-frameskip-type': 'Auto' }, label: 'frameskip' }],
  genesis_plus_gx: [{ coreOptions: { genesis_plus_gx_frameskip: 'auto' }, label: 'frameskip' }],
  mame2003_plus: [{ coreOptions: { 'mame2003-plus_frameskip': 'auto' }, label: 'frameskip' }],
  // None for melonDS and melonDS DS, on purpose: they already start at their cheapest. They draw in software at the
  // DS's own resolution (melonDS is built without OpenGL, and melonDS DS's resolution options are its OpenGL
  // renderer's), and sound isn't interpolated unless the player chooses it. A step would restart the game to change
  // nothing
  mgba: [{ coreOptions: { mgba_frameskip: 'auto' }, label: 'frameskip' }],
  mupen64plus_next: [
    { coreOptions: { 'mupen64plus-EnableCopyDepthToRDRAM': 'Off' }, label: 'depthCopy' },
    { coreOptions: { 'mupen64plus-EnableCopyColorToRDRAM': 'Off' }, label: 'colorCopy' },
    // Both resolutions: the emulator reads only the one its aspect ratio option picks, the wide one for 16:9
    {
      coreOptions: { 'mupen64plus-43screensize': '320x240', 'mupen64plus-169screensize': '640x360' },
      label: 'resolution',
    },
    { coreOptions: { 'mupen64plus-FrameDuping': 'True' }, label: 'frameskip' },
    // Fewer of the console's instructions run each frame: the most saved for a slow device, and the most a game may
    // notice, in its timing
    { coreOptions: { 'mupen64plus-CountPerOp': '3' }, label: 'cycles' },
  ],
  pcsx_rearmed: [
    { coreOptions: { pcsx_rearmed_spu_reverb: 'disabled' }, label: 'reverb' },
    { coreOptions: { pcsx_rearmed_frameskip_type: 'auto' }, label: 'frameskip' },
  ],
  picodrive: [{ coreOptions: { picodrive_frameskip: 'auto' }, label: 'frameskip' }],
  // Its frames are already skipped while it falls behind (see the app's defaults). Skipping buffer effects is left to
  // the player: it blanked the screen of the stress test, and runs slower there
  ppsspp: [
    { coreOptions: { ppsspp_skip_gpu_readbacks: 'enabled' }, label: 'readbacks' },
    { coreOptions: { ppsspp_spline_quality: 'Low' }, label: 'splines' },
    { coreOptions: { ppsspp_lower_resolution_for_effects: 'Balanced' }, label: 'effectsResolution' },
  ],
}

export const shaderStep: TuneStep = { label: 'shader', shaderOff: true }

/** What tells a step from its emulator's others: the options it sets, or the shader */
export function stepId(step: TuneStep) {
  return step.shaderOff ? 'shader' : Object.keys(step.coreOptions ?? {}).join('+')
}

/** Every step `core`'s emulator has, without the shader's */
export function getLadder(core: string) {
  return ladders[core] ?? []
}

/** Whether a game started with `options` already has `step`'s settings. The shader's step is never told from them */
export function isStepTaken(step: TuneStep, options: Record<string, string> | undefined) {
  const entries = Object.entries(step.coreOptions ?? {})
  return entries.length > 0 && entries.every(([name, value]) => options?.[name] === value)
}

/**
 * The steps still open to `core`, in order: its emulator's, less those a game started with `options` already has,
 * then the shader when `shader` is one
 */
export function getOpenSteps(core: string, options: Record<string, string> | undefined, shader: string) {
  const steps = getLadder(core).filter((step) => !isStepTaken(step, options))
  return shader ? [...steps, shaderStep] : steps
}

/** What the first `level` of `steps` come to: the options they set, and whether the shader's off */
export function getTunedSettings(steps: TuneStep[], level: number) {
  const coreOptions: Record<string, string> = {}
  let shaderOff = false
  for (const step of steps.slice(0, Math.max(0, level))) {
    Object.assign(coreOptions, step.coreOptions)
    shaderOff ||= Boolean(step.shaderOff)
  }
  return { coreOptions, shaderOff }
}

/** How a stretch of play went: too slow, fine, or fine with plenty to spare */
export type PlayVerdict = 'fine' | 'roomy' | 'slow'

/**
 * How `summary` says a game ran. Slow is short of full speed while the device worked flat out, or while most frames
 * came on time and too many didn't: a game that draws at half speed by design, each frame late alike, is fine. Roomy is full speed with the device busy for less
 * than half of each frame
 */
export function judgePlay(summary: FrameSummary): PlayVerdict {
  const dropped = summary.frames > 0 ? summary.dropped / summary.frames : 0
  // A game a few frames a second short already feels it, on a phone most of all
  const short = summary.fps < summary.target * 0.96 || dropped > 0.04
  // The usual frame on time while many aren't: frames missed for want of speed, as a game that draws at half speed by
  // design misses none it means to show. Some emulators do part of their work out of sight of the load measured
  // (the N64's, the PSP's), so this tells slow play from a game's own pace when the load reads low
  const usuallyOnTime = summary.interval.p50 > 0 && summary.interval.p50 < (1000 / summary.target) * 1.25
  if (short && (summary.loadAverage >= 0.8 || usuallyOnTime)) {
    return 'slow'
  }
  if (summary.fps >= summary.target * 0.98 && dropped < 0.01 && summary.loadAverage < 0.5) {
    return 'roomy'
  }
  return 'fine'
}

/** How a console's test ran with the settings it ended at: frames a second, the emulator's load, and its slowest frames */
export interface TestResult {
  dropped: number
  fps: number
  load: number
  low1: number
}

/** What a console's test found for its emulator on this device */
export interface TestedCore {
  at: number
  /** The steps it took to reach full speed, by their ids (see stepId), over the settings the device had */
  recommended: string[]
  /** How it ran with them */
  result?: TestResult
  /** It stayed short of full speed with every step taken */
  slow?: boolean
}

// When a console's test last changed what it asks of a device: a result from before says nothing of the test as it is
// now, and isn't gone by. The N64's was made to draw as a demanding game does (2026-12-06): before, a phone that
// struggled with games passed it easily
const testChangedAt: Record<string, number> = { mupen64plus_next: Date.UTC(2026, 11, 7) }

/** What the speed test found for `core` on this device, among `tests`, unless the test has changed since */
export function getTested(tests: Record<string, TestedCore | undefined>, core: string) {
  const tested = tests[core]
  return tested && tested.at >= (testChangedAt[core] ?? 0) ? tested : undefined
}

/**
 * The steps a test recommended that are still to take: those of `open` (see getOpenSteps) it took to reach full speed
 */
export function getRecommended(tested: TestedCore | undefined, open: TuneStep[]) {
  const ids = new Set(tested?.recommended)
  return open.filter((step) => ids.has(stepId(step)))
}
