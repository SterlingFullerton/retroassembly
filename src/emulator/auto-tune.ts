import type { FrameSummary } from './perf.ts'

// Auto-tuning: keeping a game at full speed on the device in hand. While a game plays, its frames are watched; when it
// can't keep up, a setting that costs little to the eye is lowered, the game restarted where it was with it, and so on
// down its emulator's list until it keeps up. What each game needed is kept on this device, so the next time it starts
// as it ended. A game that later runs with plenty to spare is tried one step up again, and kept there if it holds.
//
// A setting the player chose themselves, in Settings or the pause menu, is never changed; nor is anything on another
// device, where the same game may run at full quality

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

/** Every step `core`'s emulator has, the player's own choices included, without the shader's */
export function getLadder(core: string) {
  return ladders[core] ?? []
}

/**
 * The steps auto-tuning may take for `core`, in order: its emulator's, less any option the player set themselves (in
 * `chosen`), then the shader when `shader` is one
 */
export function getTuneSteps(core: string, chosen: Record<string, string> | undefined, shader: string) {
  const steps = (ladders[core] ?? []).filter(
    ({ coreOptions }) => !Object.keys(coreOptions ?? {}).some((name) => chosen?.[name] !== undefined),
  )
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

/** What's kept for one game on this device */
export interface GameTuning {
  /** Until when, in milliseconds since 1970, a step up isn't tried, as one just failed */
  ceilingUntil?: number
  /** The player undid a step: no more are taken for this game */
  held?: boolean
  /** Steps taken */
  level: number
  /** This start is a step up being tried, one below `level`'s settings */
  probing?: boolean
  /** It ran with plenty to spare: the next start tries one step up */
  roomy?: boolean
}

/** What a console's test found: the level its games start at, when, and how it ran there */
export interface TestedCore {
  at: number
  level: number
  result?: TestResult
}

/** How a console's test ran at the level it ended at: frames a second, the emulator's load, and its slowest frames */
export interface TestResult {
  dropped: number
  fps: number
  load: number
  low1: number
}

export interface TuneStore {
  /** What each console's test found its emulator needs on this device (see device-speed): where its games start */
  cores?: Record<string, TestedCore>
  enabled: boolean
  games: Record<string, GameTuning>
  /** Which of the changes to the steps below (see upgradeTuneStore) the levels kept already take into account */
  version?: number
}

/**
 * Changes to the steps that move what a level kept means, each with the emulators whose levels move down by one: a
 * level counts steps, so when a step goes, the steps after it come a level sooner. 1: the DS's resolution step, which
 * changed nothing, went from both DeSmuMEs (#37)
 */
const removedFirstSteps: Record<number, string[]> = { 1: ['desmume', 'desmume2015'] }

/** The version a store kept now is at */
export const tuneStoreVersion = 1

/** `store` with its levels made to mean what they meant when they were kept, after any change to the steps since */
export function upgradeTuneStore(store: TuneStore): TuneStore {
  const from = store.version ?? 0
  if (from >= tuneStoreVersion) {
    return store
  }
  const cores = { ...store.cores }
  const games = { ...store.games }
  for (let version = from + 1; version <= tuneStoreVersion; version += 1) {
    for (const core of removedFirstSteps[version] ?? []) {
      const tested = cores[core]
      if (tested && tested.level > 0) {
        cores[core] = { ...tested, level: tested.level - 1 }
      }
      for (const [key, tuning] of Object.entries(games)) {
        if (key.startsWith(`${core}:`) && tuning.level > 0) {
          games[key] = { ...tuning, level: tuning.level - 1 }
        }
      }
    }
  }
  return { ...store, cores, games, version: tuneStoreVersion }
}

// When a console's test last changed what it asks of a device: a result from before says nothing of the test as it is
// now, and isn't gone by. The N64's was made to draw as a demanding game does (2026-12-06): before, a phone that
// struggled with games passed it easily
const testChangedAt: Record<string, number> = { mupen64plus_next: Date.UTC(2026, 11, 7) }

/** What the device test found `core` needs on this device, unless the test has changed since */
export function getTested(store: TuneStore, core: string) {
  const tested = store.cores?.[core]
  return tested && tested.at >= (testChangedAt[core] ?? 0) ? tested : undefined
}

/** How long a failed step up keeps another from being tried */
export const ceilingFor = 14 * 24 * 60 * 60 * 1000

/** The key a game's tuning is kept by: its emulator and the game */
export function tuneKey(core: string, romId: string) {
  return `${core}:${romId}`
}

/**
 * The level a game starts at: the one it ended at, or one up from it when it last ran with plenty to spare and no step
 * up failed lately (tried, and marked as being tried). A game never tuned starts at the level the device test found
 * its emulator needs, or failing that the level most of its emulator's games on this device needed, the lower when as
 * many needed each
 */
export function getStartTuning(
  store: TuneStore,
  { core, romId }: { core: string; romId: string },
  now: number,
): GameTuning {
  const own = store.games[tuneKey(core, romId)]
  if (own) {
    if (own.roomy && own.level > 0 && !own.held && (own.ceilingUntil ?? 0) <= now) {
      return { ...own, level: own.level - 1, probing: true, roomy: false }
    }
    return { ...own, probing: false, roomy: false }
  }
  const tested = getTested(store, core)
  if (tested) {
    return { level: tested.level }
  }
  const counts = new Map<number, number>()
  for (const [key, tuning] of Object.entries(store.games)) {
    if (key.startsWith(`${core}:`)) {
      counts.set(tuning.level, (counts.get(tuning.level) ?? 0) + 1)
    }
  }
  let level = 0
  let most = 0
  for (const [each, count] of [...counts].toSorted(([a], [b]) => a - b)) {
    if (count > most) {
      level = each
      most = count
    }
  }
  return { level }
}

/**
 * The next tuning, after a stretch of play judged `verdict`, for a game with `stepCount` steps. Slow takes a step down,
 * or back down from a step up being tried, marking that step up as not to be tried for a while. Roomy notes that a
 * step up may be tried next time. Nothing changes otherwise, or when there's no step left
 */
export function nextTuning(
  tuning: GameTuning,
  verdict: PlayVerdict,
  { now, stepCount }: { now: number; stepCount: number },
) {
  if (verdict === 'slow') {
    if (tuning.held || tuning.level >= stepCount) {
      return tuning
    }
    return {
      ...tuning,
      ceilingUntil: tuning.probing ? now + ceilingFor : tuning.ceilingUntil,
      level: tuning.level + 1,
      probing: false,
      roomy: false,
    }
  }
  if (verdict === 'roomy' && tuning.level > 0 && !tuning.roomy) {
    return { ...tuning, roomy: true }
  }
  return tuning
}
