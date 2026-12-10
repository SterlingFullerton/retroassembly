import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  getLadder,
  getOpenSteps,
  getRecommended,
  getTested,
  getTunedSettings,
  isStepTaken,
  judgePlay,
  stepId,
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

await describe('recommended settings', async () => {
  await it('offers the N64 steps in order, then the shader, leaving out those a game already starts with', () => {
    assert.deepEqual(
      getOpenSteps('mupen64plus_next', undefined, 'crt/crt-geom').map(({ label }) => label),
      ['depthCopy', 'colorCopy', 'resolution', 'frameskip', 'cycles', 'shader'],
    )
    assert.deepEqual(
      getOpenSteps(
        'mupen64plus_next',
        { 'mupen64plus-43screensize': '320x240', 'mupen64plus-169screensize': '640x360' },
        '',
      ).map(({ label }) => label),
      ['depthCopy', 'colorCopy', 'frameskip', 'cycles'],
    )
    // A setting chosen, but not the step's: the step is still open
    assert.deepEqual(
      getOpenSteps('mupen64plus_next', { 'mupen64plus-43screensize': '640x480' }, '').map(({ label }) => label),
      ['depthCopy', 'colorCopy', 'resolution', 'frameskip', 'cycles'],
    )
    assert.deepEqual(
      getOpenSteps('ppsspp', undefined, '').map(({ label }) => label),
      ['readbacks', 'splines', 'effectsResolution'],
    )
    assert.deepEqual(getOpenSteps('snes9x', undefined, '').length, 0)
  })

  await it('tells every step of an emulator from its others', () => {
    for (const core of ['desmume', 'mupen64plus_next', 'pcsx_rearmed', 'ppsspp']) {
      const ids = [...getLadder(core), ...getOpenSteps(core, undefined, 'crt/crt-geom').slice(-1)].map((step) =>
        stepId(step),
      )
      assert.equal(new Set(ids).size, ids.length, core)
    }
  })

  await it('takes a step as taken only when all its options are set as it sets them', () => {
    const [reverb] = getLadder('pcsx_rearmed')
    assert.equal(isStepTaken(reverb, { pcsx_rearmed_spu_reverb: 'disabled' }), true)
    assert.equal(isStepTaken(reverb, { pcsx_rearmed_spu_reverb: 'enabled' }), false)
    assert.equal(isStepTaken(reverb, undefined), false)
  })

  await it('recommends the steps a test took, until they are applied', () => {
    const open = getOpenSteps('mupen64plus_next', undefined, 'crt/crt-geom')
    const tested = { at: Date.UTC(2027, 0, 1), recommended: open.slice(0, 2).map((step) => stepId(step)) }
    assert.deepEqual(
      getRecommended(tested, open).map(({ label }) => label),
      ['depthCopy', 'colorCopy'],
    )
    const afterOne = getOpenSteps('mupen64plus_next', { 'mupen64plus-EnableCopyDepthToRDRAM': 'Off' }, 'crt/crt-geom')
    assert.deepEqual(
      getRecommended(tested, afterOne).map(({ label }) => label),
      ['colorCopy'],
    )
    assert.deepEqual(getRecommended(undefined, open), [])
    // The shader's step, recommended, stays so only while a shader is on
    const all = { at: tested.at, recommended: open.map((step) => stepId(step)) }
    assert.equal(getRecommended(all, open).at(-1)?.label, 'shader')
    assert.equal(
      getRecommended(all, getOpenSteps('mupen64plus_next', undefined, '')).some(({ label }) => label === 'shader'),
      false,
    )
  })

  await it('adds up the settings of the steps taken', () => {
    const steps = getOpenSteps('mupen64plus_next', undefined, 'crt/crt-geom')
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

  await it("doesn't go by a result from before a console's test was changed", () => {
    const tests = {
      // The N64's test was made heavier on 2026-12-06: a result from before it says nothing of the test now
      mupen64plus_next: { at: Date.UTC(2026, 11, 1), recommended: [] },
      pcsx_rearmed: { at: Date.UTC(2026, 11, 1), recommended: ['pcsx_rearmed_spu_reverb'] },
    }
    assert.equal(getTested(tests, 'mupen64plus_next'), undefined)
    assert.deepEqual(getTested(tests, 'pcsx_rearmed')?.recommended, ['pcsx_rearmed_spu_reverb'])
    assert.equal(getTested(tests, 'ppsspp'), undefined)
    assert.equal(
      getTested({ mupen64plus_next: { at: Date.UTC(2026, 11, 8), recommended: [] } }, 'mupen64plus_next')?.at,
      Date.UTC(2026, 11, 8),
    )
  })
})
