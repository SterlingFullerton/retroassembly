import { Button, Checkbox } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { consoles } from '#@/consoles/registry.ts'
import type { ConsoleDefinition } from '#@/consoles/types.ts'
import { platformMap, type PlatformName } from '#@/constants/platform.ts'
import { getTunedSettings, getTuneSteps, judgePlay, type TuneStep } from '#@/emulator/auto-tune.ts'
import type { FrameSummary } from '#@/emulator/perf.ts'
import { stressTests } from '#@/emulator/stress-tests.ts'
import { getDeviceCoreOptions, useDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { setTestedLevel } from '#@/pages/library/hooks/use-auto-tune.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { runStressTest } from './run-stress-test.ts'

// Testing this device: each console's stress test run for a few seconds, as its games would run here, and run again a
// step lower each time it can't keep full speed, as auto-tuning would step a game down. Where each console's emulator
// ends is where its games start on this device (see getStartTuning)

interface Result {
  error?: string
  steps: TuneStep[]
  summary?: FrameSummary
}

const tested = Object.keys(stressTests) as PlatformName[]

export default function DeviceTestPage() {
  const { t } = useTranslation()
  const { preference } = usePreference()
  const device = useDeviceSettings()
  // A console whose emulator can't start without a BIOS the player hasn't added is left out
  function lacksBios(platform: PlatformName) {
    const added = new Set(preference.emulator.platform[platform]?.bioses.map(({ fileName }) => fileName))
    return ((consoles[platform] as ConsoleDefinition).bioses ?? []).some(
      ({ name, required }) => required && !added.has(name),
    )
  }
  const [chosen, setChosen] = useState<Set<PlatformName>>(
    () => new Set(tested.filter((platform) => !lacksBios(platform))),
  )
  const [running, setRunning] = useState<PlatformName>()
  const [results, setResults] = useState<Partial<Record<PlatformName, Result>>>({})
  const stage = useRef<HTMLDivElement>(null)
  const stopper = useRef<AbortController>(undefined)

  async function testOne(platform: PlatformName, signal: AbortSignal) {
    const settings = preference.emulator.platform[platform]
    const { core } = settings
    const own = settings.shader
    const shader = (own === 'inherit' || own === undefined ? preference.emulator.shader : own) || ''
    const steps = getTuneSteps(core, device.core[core], shader)
    const bios = settings.bioses.map(({ fileId, fileName }) => ({ fileContent: getFileUrl(fileId), fileName }))
    let level = 0
    for (;;) {
      const tuned = getTunedSettings(steps, level)
      if (!stage.current) {
        return
      }
      const summary = await runStressTest({
        bios,
        core,
        coreOptions: { ...getDeviceCoreOptions(core, device), ...tuned.coreOptions },
        platform,
        shader: tuned.shaderOff ? '' : shader,
        signal,
        stage: stage.current,
      })
      const result: Result = { steps: steps.slice(0, level), summary }
      setResults((before) => ({ ...before, [platform]: result }))
      if (judgePlay(summary) !== 'slow' || level >= steps.length) {
        setTestedLevel(core, level)
        return
      }
      level += 1
    }
  }

  async function start() {
    const controller = new AbortController()
    stopper.current = controller
    setResults({})
    // A console sold under two names (the NES and the Famicom) runs its test once, for both
    const done = new Map<string, PlatformName>()
    for (const platform of tested) {
      if (!chosen.has(platform) || lacksBios(platform) || controller.signal.aborted) {
        continue
      }
      const same = `${preference.emulator.platform[platform].core}:${stressTests[platform]}`
      const earlier = done.get(same)
      if (earlier) {
        setResults((before) => ({ ...before, [platform]: before[earlier] }))
        continue
      }
      done.set(same, platform)
      setRunning(platform)
      try {
        await testOne(platform, controller.signal)
      } catch (error) {
        if (controller.signal.aborted) {
          break
        }
        setResults((before) => ({ ...before, [platform]: { error: String(error), steps: [] } }))
      }
    }
    stage.current?.replaceChildren()
    setRunning(undefined)
    stopper.current = undefined
  }

  function describe(platform: PlatformName) {
    if (lacksBios(platform)) {
      return t('deviceTest.needsBios')
    }
    const result = results[platform]
    if (running === platform && !result?.summary) {
      return t('deviceTest.running')
    }
    if (!result) {
      return ''
    }
    if (result.error) {
      return t('deviceTest.failed')
    }
    const fps = Math.round(result.summary?.fps ?? 0)
    const load = Math.round((result.summary?.loadAverage ?? 0) * 100)
    const stepped =
      result.steps.length > 0 ? t('deviceTest.steps', { count: result.steps.length }) : t('deviceTest.noSteps')
    return `${t('deviceTest.result', { fps, load })}\n${stepped}`
  }

  return (
    <main className='flex w-full flex-col gap-6 p-4 lg:p-8'>
      <div className='flex flex-col gap-2'>
        <h1 className='text-3xl font-semibold'>{t('deviceTest.title')}</h1>
        <p className='max-w-2xl text-sm text-(--gray-11)'>{t('deviceTest.note')}</p>
      </div>
      <div className='flex gap-2'>
        {running ? (
          <Button color='gray' onClick={() => stopper.current?.abort()} variant='soft'>
            {t('deviceTest.stop')}
          </Button>
        ) : (
          <Button disabled={chosen.size === 0} onClick={start}>
            {t('deviceTest.start')}
          </Button>
        )}
      </div>
      <div className='grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'>
        {/* The test running, first on a narrow screen and beside the list on a wide one, kept in sight as the list scrolls */}
        <div
          className='sticky top-0 z-10 aspect-4/3 w-full overflow-hidden rounded-lg bg-black lg:top-4 lg:order-last'
          ref={stage}
        />
        <ul className='flex flex-col divide-y divide-(--gray-a4)'>
          {tested.map((platform) => (
            <li className='flex items-center gap-3 py-2' key={platform}>
              <Checkbox
                checked={chosen.has(platform) && !lacksBios(platform)}
                disabled={Boolean(running) || lacksBios(platform)}
                onCheckedChange={(checked) =>
                  setChosen((before) => {
                    const next = new Set(before)
                    if (checked) {
                      next.add(platform)
                    } else {
                      next.delete(platform)
                    }
                    return next
                  })
                }
              />
              <span className={clsx('flex-1 text-sm', running === platform && 'font-semibold')}>
                {t(platformMap[platform].displayNameI18nKey)}
              </span>
              <span className='text-right text-xs whitespace-pre-line text-(--gray-11)'>{describe(platform)}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
