import { Button } from '@radix-ui/themes'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { consoles } from '#@/consoles/registry.ts'
import type { ConsoleDefinition } from '#@/consoles/types.ts'
import { platformMap } from '#@/constants/platform.ts'
import { getTunedSettings, getTuneSteps, judgePlay, type TuneStep } from '#@/emulator/auto-tune.ts'
import { getDeviceCoreOptions, useDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { forgetCore, setTestedLevel, useTuneStore } from '#@/pages/library/hooks/use-auto-tune.ts'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { runStressTest } from './run-stress-test.ts'

// How a console runs on this device: a short test of its emulator, run as its games are, and run again a step lower
// each time it can't keep full speed. Where it ends is where the console's games start here, said in plain words

/** What a step changes, said as a setting and what it means for play */
function StepLine({ step }: Readonly<{ step: TuneStep }>) {
  const { t } = useTranslation()
  return (
    <li className='flex flex-col'>
      <span className='font-semibold'>{t(`deviceSpeed.change.${step.label}`)}</span>
      <span className='text-xs text-(--gray-11)'>{t(`deviceSpeed.effect.${step.label}`)}</span>
    </li>
  )
}

export function DeviceSpeed({ platform }: Readonly<{ platform: string }>) {
  const { t } = useTranslation()
  const { formatDate } = useDate()
  const { preference } = usePreference()
  const device = useDeviceSettings()
  const store = useTuneStore()
  const [testing, setTesting] = useState<TuneStep | 'full'>()
  const [failed, setFailed] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const stopper = useRef<AbortController>(undefined)

  const settings = preference.emulator.platform[platform]
  const { core } = settings
  const own = settings.shader
  const shader = (own === 'inherit' || own === undefined ? preference.emulator.shader : own) || ''
  const steps = getTuneSteps(core, device.core[core], shader)
  const tested = store.cores?.[core]
  const applied = steps.slice(0, tested?.level ?? 0)
  const added = new Set(settings.bioses.map(({ fileName }) => fileName))
  const lacksBios = ((consoles[platform as keyof typeof consoles] as ConsoleDefinition).bioses ?? []).some(
    ({ name, required }) => required && !added.has(name),
  )
  const name = t(platformMap[platform]?.displayNameI18nKey ?? '')

  async function test() {
    const controller = new AbortController()
    stopper.current = controller
    setFailed(false)
    const bios = settings.bioses.map(({ fileId, fileName }) => ({ fileContent: getFileUrl(fileId), fileName }))
    try {
      for (let level = 0; ; level += 1) {
        setTesting(level === 0 ? 'full' : steps[level - 1])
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
          signal: controller.signal,
          stage: stage.current,
        })
        if (judgePlay(summary) !== 'slow' || level >= steps.length) {
          setTestedLevel(core, level)
          return
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setFailed(true)
      }
    } finally {
      stage.current?.replaceChildren()
      setTesting(undefined)
      stopper.current = undefined
    }
  }

  function status() {
    if (lacksBios) {
      return t('deviceSpeed.needsBios')
    }
    if (failed) {
      return t('deviceSpeed.failed')
    }
    if (!tested) {
      return t('deviceSpeed.untested')
    }
    return applied.length > 0 ? t('deviceSpeed.lowered', { name }) : t('deviceSpeed.full', { name })
  }

  return (
    <div className='flex flex-col gap-3 text-sm'>
      <p className='text-(--gray-11)'>{t('deviceSpeed.note', { name })}</p>

      {/* The test's picture, there only while it runs */}
      <div
        className={testing ? 'aspect-4/3 w-full max-w-sm overflow-hidden rounded-lg bg-black' : 'hidden'}
        ref={stage}
      />
      {testing ? (
        <div className='flex flex-col gap-2'>
          <div className='flex items-center gap-3'>
            <span className='text-(--gray-11)'>
              {testing === 'full'
                ? t('deviceSpeed.testingFull')
                : t('deviceSpeed.testingStep', { step: t(`deviceSpeed.change.${testing.label}`) })}
            </span>
            <Button color='gray' onClick={() => stopper.current?.abort()} size='1' variant='soft'>
              {t('deviceSpeed.stop')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className='flex flex-col gap-2'>
            <span>{status()}</span>
            {tested && applied.length > 0 && !failed && !lacksBios ? (
              <ul className='flex flex-col gap-2 border-l-2 border-(--gray-a5) pl-3'>
                {applied.map((step) => (
                  <StepLine key={step.label} step={step} />
                ))}
              </ul>
            ) : null}
            {tested && !lacksBios ? (
              <span className='text-xs text-(--gray-11)'>
                {t('deviceSpeed.testedOn', { date: formatDate(new Date(tested.at)) })}
              </span>
            ) : null}
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button disabled={lacksBios} onClick={test} size='1'>
              {tested ? t('deviceSpeed.testAgain') : t('deviceSpeed.test')}
            </Button>
            {tested ? (
              <Button color='gray' onClick={() => forgetCore(core)} size='1' variant='soft'>
                {t('deviceSpeed.reset')}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
