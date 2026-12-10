import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ceilingFor,
  getStartTuning,
  getTunedSettings,
  getTuneSteps,
  judgePlay,
  nextTuning,
  type TuneStore,
  tuneStoreVersion,
  upgradeTuneStore,
} from '#@/emulator/auto-tune.ts'
import type { FrameSummary } from '#@/emulator/perf.ts'

const spread = { avg: 0, max: 0, min: 0, p50: 0, p95: 0, p99: 0 }

function summary(values: Partial<FrameSummary>): FrameSummary {
  return {
    draws: 0,
    dropped: 0,
    fps: 60,
    frames: 600,
    interval: spread,
    loadAverage: 0.7,
    loadPeak: 1,
    low01: 60,
    low1: 60,
    overBudget: 0,
    target: 60,
    work: spread,
    ...values,
  }
}

const now = 1_000_000

await describe('auto-tuning', async () => {
  await it('takes the N64 steps in order, then the shader, leaving out what the player set', () => {
    assert.deepEqual(
      getTuneSteps('mupen64plus_next', undefined, 'crt/crt-geom').map(({ label }) => label),
      ['depthCopy', 'colorCopy', 'resolution', 'frameskip', 'cycles', 'shader'],
    )
    assert.deepEqual(
      getTuneSteps('mupen64plus_next', { 'mupen64plus-43screensize': '640x480' }, '').map(({ label }) => label),
      ['depthCopy', 'colorCopy', 'frameskip', 'cycles'],
    )
    assert.deepEqual(
      getTuneSteps('mupen64plus_next', { 'mupen64plus-169screensize': '1280x720' }, '').map(({ label }) => label),
      ['depthCopy', 'colorCopy', 'frameskip', 'cycles'],
    )
    assert.deepEqual(
      getTuneSteps('ppsspp', undefined, '').map(({ label }) => label),
      ['readbacks', 'splines', 'effectsResolution'],
    )
    assert.deepEqual(getTuneSteps('snes9x', undefined, '').length, 0)
  })

  await it('adds up the settings of the steps taken', () => {
    const steps = getTuneSteps('mupen64plus_next', undefined, 'crt/crt-geom')
    assert.deepEqual(getTunedSettings(steps, 0), { coreOptions: {}, shaderOff: false })
    assert.deepEqual(getTunedSettings(steps, 2), {
      coreOptions: { 'mupen64plus-EnableCopyColorToRDRAM': 'Off', 'mupen64plus-EnableCopyDepthToRDRAM': 'Off' },
      shaderOff: false,
    })
    // The N64's resolution is lowered for either aspect ratio: 4:3 games read one option, 16:9 the other (#38)
    assert.deepEqual(getTunedSettings(steps, 3).coreOptions, {
      'mupen64plus-43screensize': '320x240',
      'mupen64plus-169screensize': '640x360',
      'mupen64plus-EnableCopyColorToRDRAM': 'Off',
      'mupen64plus-EnableCopyDepthToRDRAM': 'Off',
    })
    assert.equal(getTunedSettings(steps, 5).shaderOff, false)
    assert.equal(getTunedSettings(steps, 6).shaderOff, true)
  })

  await it('calls play slow only when the device was working flat out', () => {
    assert.equal(judgePlay(summary({ dropped: 101, fps: 48, frames: 485, loadAverage: 1.04 })), 'slow')
    // Half speed by design, with the device half idle: every frame late alike
    assert.equal(
      judgePlay(summary({ dropped: 299, fps: 30, frames: 300, interval: { ...spread, p50: 33.3 }, loadAverage: 0.4 })),
      'fine',
    )
    // Most frames on time and many not, with the load reading low, as the DS's emulator can
    assert.equal(
      judgePlay(summary({ dropped: 120, fps: 41, frames: 410, interval: { ...spread, p50: 16.7 }, loadAverage: 0.36 })),
      'slow',
    )
    assert.equal(judgePlay(summary({ dropped: 3, fps: 59.7, frames: 598, loadAverage: 0.67 })), 'fine')
    assert.equal(judgePlay(summary({ fps: 60, loadAverage: 0.3 })), 'roomy')
  })

  await it('steps down when slow, until there are no steps left or the player undid one', () => {
    assert.equal(nextTuning({ level: 0 }, 'slow', { now, stepCount: 3 }).level, 1)
    assert.equal(nextTuning({ level: 3 }, 'slow', { now, stepCount: 3 }).level, 3)
    assert.equal(nextTuning({ held: true, level: 1 }, 'slow', { now, stepCount: 3 }).level, 1)
    assert.equal(nextTuning({ level: 1 }, 'fine', { now, stepCount: 3 }).level, 1)
  })

  await it('tries a step up after a roomy run, and holds off a while when it fails', () => {
    const roomy = nextTuning({ level: 2 }, 'roomy', { now, stepCount: 3 })
    assert.equal(roomy.roomy, true)
    const store: TuneStore = { enabled: true, games: { 'mupen64plus_next:a': roomy } }
    const trying = getStartTuning(store, { core: 'mupen64plus_next', romId: 'a' }, now)
    assert.deepEqual([trying.level, trying.probing], [1, true])
    const failed = nextTuning(trying, 'slow', { now, stepCount: 3 })
    assert.equal(failed.level, 2)
    assert.equal(failed.ceilingUntil, now + ceilingFor)
    const again = getStartTuning(
      { enabled: true, games: { 'mupen64plus_next:a': { ...failed, roomy: true } } },
      { core: 'mupen64plus_next', romId: 'a' },
      now,
    )
    assert.equal(again.level, 2)
  })

  await it('starts a new game where most of its emulator’s games ended', () => {
    const store: TuneStore = {
      enabled: true,
      games: { 'mupen64plus_next:a': { level: 3 }, 'mupen64plus_next:b': { level: 3 }, 'snes9x:c': { level: 0 } },
    }
    assert.equal(getStartTuning(store, { core: 'mupen64plus_next', romId: 'new' }, now).level, 3)
    assert.equal(getStartTuning(store, { core: 'pcsx_rearmed', romId: 'new' }, now).level, 0)
  })

  await it('starts a new game where the device test found its emulator needs to be', () => {
    const store: TuneStore = {
      cores: { mupen64plus_next: { at: Date.UTC(2027, 0, 1), level: 1 } },
      enabled: true,
      games: { 'mupen64plus_next:a': { level: 3 } },
    }
    assert.equal(getStartTuning(store, { core: 'mupen64plus_next', romId: 'new' }, now).level, 1)
    assert.equal(getStartTuning(store, { core: 'mupen64plus_next', romId: 'a' }, now).level, 3)
  })

  await it("doesn't go by a result from before a console's test was changed", () => {
    const store: TuneStore = {
      cores: {
        // The N64's test was made heavier on 2026-12-06: a result from before it says nothing of the test now
        mupen64plus_next: { at: Date.UTC(2026, 11, 1), level: 0 },
        pcsx_rearmed: { at: Date.UTC(2026, 11, 1), level: 1 },
      },
      enabled: true,
      games: { 'mupen64plus_next:a': { level: 2 } },
    }
    assert.equal(getStartTuning(store, { core: 'mupen64plus_next', romId: 'new' }, now).level, 2)
    assert.equal(getStartTuning(store, { core: 'pcsx_rearmed', romId: 'new' }, now).level, 1)
  })
})

await describe('levels kept before a step was removed', async () => {
  const kept = {
    cores: { desmume: { at: 1, level: 2 }, desmume2015: { at: 1, level: 0 }, mgba: { at: 1, level: 1 } },
    enabled: true,
    games: {
      'desmume:a': { level: 1, roomy: true },
      'desmume:b': { held: true, level: 3 },
      'desmume:d': { level: 0 },
      'desmume2015:c': { level: 1 },
      'mgba:e': { level: 1 },
    },
  }

  await it("moves both DeSmuMEs' levels down one, as their first step, the resolution, is gone", () => {
    const upgraded = upgradeTuneStore(kept)
    assert.deepEqual(upgraded.games, {
      'desmume:a': { level: 0, roomy: true },
      'desmume:b': { held: true, level: 2 },
      'desmume:d': { level: 0 },
      'desmume2015:c': { level: 0 },
      'mgba:e': { level: 1 },
    })
    assert.deepEqual(upgraded.cores, {
      desmume: { at: 1, level: 1 },
      desmume2015: { at: 1, level: 0 },
      mgba: { at: 1, level: 1 },
    })
    assert.equal(upgraded.version, tuneStoreVersion)
  })

  await it('moves them only once', () => {
    const once = upgradeTuneStore(kept)
    assert.equal(upgradeTuneStore(once), once)
  })
})
