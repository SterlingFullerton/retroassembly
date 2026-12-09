import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { emulators } from '#@/consoles/emulators.ts'
import { coreOptionsMap } from '#@/constants/core.ts'
import { defaultPreference } from '#@/constants/preference.ts'
import { getLadder, shaderStep, type TuneStep } from '#@/emulator/auto-tune.ts'

// Every emulator's auto-tune steps checked against its list of options: a step must name an option the emulator has,
// with a value it offers, and change it from what a game starts with. A step that changes nothing restarts the game
// for no gain (as the DS's resolution step did, #37)

type Catalog = Record<string, { defaultOption?: string; name: string; options: string[] }[]>

const catalog = coreOptionsMap as Catalog
const appDefaults = defaultPreference.emulator.core as Record<string, Record<string, string> | undefined>
const ladders = Object.keys(emulators)
  .map((core) => ({ core, steps: getLadder(core) }))
  .filter(({ steps }) => steps.length > 0)

/** What a game starts with for an option: the app's own default where it sets one, else the emulator's */
function startingValue(core: string, name: string) {
  const option = catalog[core]?.find((each) => each.name === name)
  return appDefaults[core]?.[name] ?? option?.defaultOption ?? option?.options[0]
}

await describe('auto-tune steps', async () => {
  await it('has steps for some emulators', () => {
    assert.ok(ladders.length > 5)
  })

  await it('names only options an emulator has, with values it offers', () => {
    for (const { core, steps } of ladders) {
      for (const step of steps) {
        for (const [name, value] of Object.entries(step.coreOptions ?? {})) {
          const option = catalog[core]?.find((each) => each.name === name)
          assert.ok(option, `${core}: ${name} isn't one of its options`)
          assert.ok(option.options.includes(value), `${core}: ${name} has no choice ${value}`)
        }
      }
    }
  })

  await it('changes something with every step', () => {
    for (const { core, steps } of ladders) {
      for (const step of steps) {
        const changes = Object.entries(step.coreOptions ?? {}).filter(
          ([name, value]) => startingValue(core, name) !== value,
        )
        assert.ok(changes.length > 0 || step.shaderOff, `${core}: the ${step.label} step changes nothing`)
      }
    }
  })

  await it('says what every step did, in every language', async () => {
    const labels = new Set<TuneStep['label']>([shaderStep.label])
    for (const { steps } of ladders) {
      for (const { label } of steps) {
        labels.add(label)
      }
    }
    for (const language of ['cs', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'zh-CN', 'zh-TW']) {
      const strings = JSON.parse(await readFile(`src/locales/${language}.json`, 'utf8')) as Record<string, string>
      for (const label of labels) {
        for (const key of [
          `autoTune.steps.${label}`,
          `deviceSpeed.setting.${label}`,
          `deviceSpeed.change.${label}`,
          `deviceSpeed.effect.${label}`,
        ]) {
          assert.ok(strings[key], `${language} has no ${key}`)
        }
      }
    }
  })
})
