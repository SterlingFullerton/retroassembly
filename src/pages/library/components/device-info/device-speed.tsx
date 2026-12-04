import { Badge, Button, Switch } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { consoles } from '#@/consoles/registry.ts'
import { orderedShaders } from '#@/consoles/shaders.ts'
import type { ConsoleDefinition } from '#@/consoles/types.ts'
import { type CoreName, coreDisplayNameMap, coreOptionsMap } from '#@/constants/core.ts'
import { platformMap, type PlatformName } from '#@/constants/platform.ts'
import { defaultPreference } from '#@/constants/preference.ts'
import {
  getLadder,
  getTunedSettings,
  getTuneSteps,
  judgePlay,
  shaderStep,
  type TestResult,
  type TuneStep,
} from '#@/emulator/auto-tune.ts'
import { type FrameBar, frameBars, frameBudget, type FrameSummary } from '#@/emulator/perf.ts'
import type { PictureEdges } from '#@/emulator/picture-edges.ts'
import {
  getDeviceCoreOptions,
  setDeviceCoreOptions,
  setDevicePlatformShader,
  useDeviceSettings,
} from '#@/pages/library/hooks/device-settings.ts'
import { forgetCore, setTestedLevel, useTuneStore } from '#@/pages/library/hooks/use-auto-tune.ts'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { runStressTest } from './run-stress-test.ts'

// How a console runs on this device: a short test of its emulator, run as its games are, and run again a step lower
// each time it can't keep full speed. Where it ends is where the console's games start here. Its window, with a graph
// of its frames under it, and its figures keep their place whether a test runs or not, so nothing moves as one starts
// or ends. With them, each setting the test may lower, with a switch to set it here by hand

/** Each console's picture shape as its test last found it, so its window has that shape before the test starts */
const shapesKey = 'retroassembly-test-shapes'
/** The window's height, and the graph's bars */
const windowHeight = '15rem'
const barCount = 60

function loadShapes(): Record<string, number> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(shapesKey) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

function keepShape(platform: string, aspect: number) {
  try {
    globalThis.localStorage?.setItem(shapesKey, JSON.stringify({ ...loadShapes(), [platform]: aspect }))
  } catch {}
}

/** And the black its emulator leaves at the picture's edges, trimmed from the start of the next test */
const edgesKey = 'retroassembly-test-edges'

function loadEdges(): Record<string, PictureEdges> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(edgesKey) ?? '{}') as Record<string, PictureEdges>
  } catch {
    return {}
  }
}

function keepEdges(platform: string, edges: PictureEdges) {
  try {
    globalThis.localStorage?.setItem(edgesKey, JSON.stringify({ ...loadEdges(), [platform]: edges }))
  } catch {}
}

function toResult(summary: FrameSummary): TestResult {
  return {
    draws: summary.draws,
    dropped: summary.dropped,
    fps: summary.fps,
    frameMax: summary.interval.max,
    frameP50: summary.interval.p50,
    frameP95: summary.interval.p95,
    frames: summary.frames,
    load: summary.loadAverage,
    low1: summary.low1,
    overBudget: summary.overBudget,
    target: summary.target,
    workMax: summary.work.max,
    workP50: summary.work.p50,
    workP95: summary.work.p95,
  }
}

function countText(value?: number) {
  return value === undefined ? undefined : String(Math.round(value))
}

/**
 * A setting the test may lower, by its name, with a switch to set it here. Under it, while lowered, what that costs;
 * marked while the test tries it
 */
function SettingRow({
  checked,
  disabled,
  lowered,
  onChange,
  step,
  trying,
}: Readonly<{
  checked: boolean
  disabled: boolean
  lowered: boolean
  onChange: (checked: boolean) => void
  step: TuneStep
  trying: boolean
}>) {
  const { t } = useTranslation()
  return (
    <li className='flex items-center justify-between gap-4 py-1.5'>
      <span className='flex min-w-0 flex-col'>
        <span className='flex items-center gap-2'>
          {t(`deviceSpeed.setting.${step.label}`)}
          {trying ? <Badge color='gray'>{t('deviceSpeed.stepTrying')}</Badge> : null}
        </span>
        {lowered ? <span className='text-xs text-(--amber-11)'>{t(`deviceSpeed.effect.${step.label}`)}</span> : null}
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} size='1' />
    </li>
  )
}

/** One of the main figures, with what it is under it */
function Figure({ label, value }: Readonly<{ label: string; value?: string }>) {
  return (
    <div className='flex flex-col rounded-md bg-(--gray-a3) px-2 py-1.5'>
      <span className='text-base font-semibold tabular-nums'>{value ?? '–'}</span>
      <span className='text-[11px] leading-tight text-(--gray-11)'>{label}</span>
    </div>
  )
}

/** A figure of the details: its label, and its value or a dash while there's none */
function Detail({ label, value }: Readonly<{ label: string; value?: string }>) {
  return (
    <div className='flex justify-between gap-6 py-1'>
      <dt className='text-(--gray-11)'>{label}</dt>
      <dd className='text-right tabular-nums'>{value ?? '–'}</dd>
    </div>
  )
}

/** A group of the details, under its title */
function DetailGroup({ children, title }: Readonly<{ children: ReactNode; title: string }>) {
  return (
    <section className='flex flex-col gap-1 rounded-lg bg-(--gray-a2) px-3 py-2'>
      <h5 className='font-semibold text-(--gray-12)'>{title}</h5>
      {children}
    </section>
  )
}

/** Milliseconds to a tenth, or a dash while there are none */
function msText(value?: number) {
  return value === undefined ? '–' : value.toFixed(1)
}

/**
 * The frames of the last few seconds, a bar each run of them, as tall as its slowest: the dashed line is a full-speed
 * frame's time. Amber for a late frame, red for a hitch
 */
function FrameGraph({ bars }: Readonly<{ bars: FrameBar[] }>) {
  const width = barCount * 3
  const height = 40
  return (
    <svg aria-hidden className='block h-10 w-full' preserveAspectRatio='none' viewBox={`0 0 ${width} ${height}`}>
      <line
        stroke='var(--gray-8)'
        strokeDasharray='3 3'
        strokeWidth={0.5}
        vectorEffect='non-scaling-stroke'
        x1={0}
        x2={width}
        y1={height / 2}
        y2={height / 2}
      />
      {bars.map((bar, index) => {
        const tall = Math.max(1, bar.height * height)
        return (
          <rect
            className={clsx({
              'fill-(--amber-9)': bar.late && !bar.stalled,
              'fill-(--green-9)': !bar.late,
              'fill-(--red-9)': bar.stalled,
            })}
            height={tall}
            // The bars only ever change in place, so their place is their identity
            // eslint-disable-next-line react/no-array-index-key
            key={index}
            width={2}
            x={(barCount - bars.length + index) * 3}
            y={height - tall}
          />
        )
      })}
    </svg>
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
  const [live, setLive] = useState<TestResult>()
  const [bars, setBars] = useState<FrameBar[]>([])
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [aspect, setAspect] = useState(() => loadShapes()[platform] ?? 4 / 3)
  const stage = useRef<HTMLDivElement>(null)
  const stopper = useRef<AbortController>(undefined)

  const settings = preference.emulator.platform[platform]
  const core = settings.core as CoreName
  const own = settings.shader
  const shader = (own === 'inherit' || own === undefined ? preference.emulator.shader : own) || ''
  const chosen = device.core[core] ?? {}
  // The steps the test and auto-tuning may take, the player's own choices left out; and those the test took
  const steps = getTuneSteps(core, chosen, shader)
  const tested = store.cores?.[core]
  const learned = steps.slice(0, tested?.level ?? 0)
  // Every setting the console's emulator may lower, the shader's too while there's one or it's off here
  const shaderOffHere = device.platformShaders[platform as PlatformName] === ''
  const rows = [...getLadder(core), ...(shader || shaderOffHere ? [shaderStep] : [])]
  const added = new Set(settings.bioses.map(({ fileName }) => fileName))
  const lacksBios = ((consoles[platform as keyof typeof consoles] as ConsoleDefinition).bioses ?? []).some(
    ({ name, required }) => required && !added.has(name),
  )
  const name = t(platformMap[platform]?.displayNameI18nKey ?? '')

  /** Whether `step`'s setting is lowered here: set so by hand, or by the test */
  function isLowered(step: TuneStep) {
    if (learned.some(({ label }) => label === step.label)) {
      return true
    }
    if (step.shaderOff) {
      return shaderOffHere
    }
    return Object.entries(step.coreOptions ?? {}).every(([option, value]) => chosen[option] === value)
  }

  /**
   * Sets `step`'s setting by hand, `lowered` or not. What the test lowered becomes the same settings by hand first, so
   * every setting then says itself what the console's games start with
   */
  function setLowered(step: TuneStep, lowered: boolean) {
    for (const each of learned) {
      if (each.shaderOff) {
        setDevicePlatformShader(platform as PlatformName, '')
      } else if (each.coreOptions) {
        setDeviceCoreOptions(core, each.coreOptions)
      }
    }
    if (tested && learned.length > 0) {
      setTestedLevel(core, 0, tested.result)
    }
    if (step.shaderOff) {
      setDevicePlatformShader(platform as PlatformName, lowered ? '' : undefined)
      return
    }
    // Back up is the app's default for the option, or the emulator's own: set by hand, so auto-tuning leaves it be
    const appDefaults: Record<string, string | undefined> = defaultPreference.emulator.core[core] ?? {}
    function defaultOf(option: string) {
      return appDefaults[option] ?? coreOptionsMap[core]?.find(({ name: each }) => each === option)?.defaultOption
    }
    setDeviceCoreOptions(
      core,
      Object.fromEntries(
        Object.entries(step.coreOptions ?? {}).map(([option, value]) => [option, lowered ? value : defaultOf(option)]),
      ),
    )
  }

  /** Back to the app's defaults: the test's result forgotten, and every setting it may lower as the app has it */
  function useDefaults() {
    forgetCore(core)
    const options: Record<string, undefined> = {}
    for (const step of getLadder(core)) {
      for (const option of Object.keys(step.coreOptions ?? {})) {
        options[option] = undefined
      }
    }
    setDeviceCoreOptions(core, options)
    if (shaderOffHere) {
      setDevicePlatformShader(platform as PlatformName, undefined)
    }
  }

  async function test() {
    const controller = new AbortController()
    stopper.current = controller
    setFailed(false)
    setLive(undefined)
    setBars([])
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
          edges: loadEdges()[platform],
          onEdges: (edges) => keepEdges(platform, edges),
          onSample: (sample, recent) => {
            setLive(toResult(sample))
            setBars(frameBars(recent, barCount, frameBudget(sample.target)))
          },
          onShape: (shape) => {
            setAspect(shape)
            keepShape(platform, shape)
          },
          platform,
          shader: tuned.shaderOff ? '' : shader,
          signal: controller.signal,
          stage: stage.current,
        })
        if (judgePlay(summary) !== 'slow' || level >= steps.length) {
          setTestedLevel(core, level, toResult(summary))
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
      setLive(undefined)
      stopper.current = undefined
    }
  }

  const loweredCount = rows.filter((step) => isLowered(step)).length

  function badge() {
    if (testing) {
      return <Badge color='gray'>{t('deviceSpeed.badge.testing')}</Badge>
    }
    if (lacksBios) {
      return <Badge color='gray'>{t('deviceSpeed.badge.needsBios')}</Badge>
    }
    if (failed) {
      return <Badge color='red'>{t('deviceSpeed.badge.failed')}</Badge>
    }
    if (!tested) {
      return <Badge color='gray'>{t('deviceSpeed.badge.untested')}</Badge>
    }
    return loweredCount > 0 ? (
      <Badge color='amber'>{t('deviceSpeed.badge.lowered', { count: loweredCount })}</Badge>
    ) : (
      <Badge color='green'>{t('deviceSpeed.badge.full')}</Badge>
    )
  }

  // A line beside the badge, where there's more to say than it does
  function note() {
    if (testing) {
      return testing === 'full'
        ? undefined
        : t('deviceSpeed.testingStep', { step: t(`deviceSpeed.change.${testing.label}`) })
    }
    if (lacksBios) {
      return t('deviceSpeed.needsBios')
    }
    if (failed) {
      return t('deviceSpeed.failed')
    }
    if (tested) {
      return t('deviceSpeed.testedOn', { date: formatDate(new Date(tested.at)) })
    }
  }

  // While a test runs, the step it's trying and those before it are lowered for the try
  const tryingIndex = testing && testing !== 'full' ? steps.indexOf(testing) : -1
  function rowState(step: TuneStep) {
    if (!testing) {
      return { lowered: isLowered(step), trying: false }
    }
    const index = steps.findIndex(({ label }) => label === step.label)
    if (index === -1) {
      return { lowered: isLowered(step), trying: false }
    }
    return { lowered: index <= tryingIndex, trying: index === tryingIndex }
  }

  // While testing, the last second's figures; otherwise the last test's
  const shown = testing ? live : tested?.result
  const shaderName =
    !shader || rows.some((step) => step.shaderOff && isLowered(step))
      ? t('settings.shaderOff')
      : (orderedShaders.find(({ id }) => id === shader)?.name ?? shader.slice(shader.lastIndexOf('/') + 1))

  function fpsText(value?: number) {
    return value === undefined ? undefined : t('deviceSpeed.fpsValue', { fps: Math.round(value) })
  }
  function percentText(value?: number) {
    return value === undefined ? undefined : t('deviceSpeed.percent', { value: Math.round(value * 100) })
  }

  return (
    <div className='flex flex-col gap-4 text-sm sm:flex-row sm:items-start'>
      {/* The test's window in the console's shape, there all the time, with the graph of its frames under it */}
      <div
        className='flex shrink-0 flex-col gap-1.5 self-center sm:self-start'
        style={{ width: `min(100%, ${windowHeight} * ${aspect})` }}
      >
        <div className='relative w-full overflow-hidden rounded-lg bg-black' style={{ aspectRatio: String(aspect) }}>
          <div className='absolute inset-0' ref={stage} />
          {testing ? null : (
            <button
              aria-label={tested ? t('deviceSpeed.testAgain') : t('deviceSpeed.test')}
              className='absolute inset-0 flex items-center justify-center text-white/60 transition-colors enabled:hover:text-white disabled:cursor-not-allowed disabled:opacity-40'
              data-sn-enabled
              disabled={lacksBios}
              onClick={test}
              type='button'
            >
              <span className='icon-[mdi--play-circle-outline] size-14' />
            </button>
          )}
        </div>
        <div className='rounded-md bg-(--gray-a3) px-2 py-1.5' title={t('deviceSpeed.graph')}>
          <FrameGraph bars={bars} />
        </div>
      </div>

      <div className='flex max-w-md min-w-0 flex-1 flex-col gap-3'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          {badge()}
          <span className='text-xs text-(--gray-11)'>{note()}</span>
        </div>

        <div className='grid grid-cols-4 gap-1.5'>
          <Figure label={t('deviceSpeed.metric.fps')} value={fpsText(shown?.fps)} />
          <Figure label={t('deviceSpeed.metric.load')} value={percentText(shown?.load)} />
          <Figure label={t('deviceSpeed.metric.low1')} value={fpsText(shown?.low1)} />
          <Figure label={t('deviceSpeed.metric.dropped')} value={countText(shown?.dropped)} />
        </div>

        {/* The settings the test may lower, each with a switch to set it by hand */}
        {rows.length > 0 ? (
          <ul className='flex flex-col divide-y divide-(--gray-a4)'>
            {rows.map((step) => {
              const { lowered, trying } = rowState(step)
              // On is the setting's usual way; frame skipping, which a lower setting turns on, the other way round
              const checked = step.label === 'frameskip' ? lowered : !lowered
              return (
                <SettingRow
                  checked={checked}
                  disabled={Boolean(testing)}
                  key={step.label}
                  lowered={lowered}
                  onChange={(on) => setLowered(step, step.label === 'frameskip' ? on : !on)}
                  step={step}
                  trying={trying}
                />
              )
            })}
          </ul>
        ) : (
          <p className='text-xs text-(--gray-11)'>{t('deviceSpeed.nothingToLower', { name })}</p>
        )}

        <div className='flex flex-wrap items-center gap-2'>
          {testing ? (
            <Button color='gray' onClick={() => stopper.current?.abort()} size='1' variant='soft'>
              {t('deviceSpeed.stop')}
            </Button>
          ) : (
            <>
              <Button disabled={lacksBios} onClick={test} size='1'>
                {tested ? t('deviceSpeed.testAgain') : t('deviceSpeed.test')}
              </Button>
              {tested || loweredCount > 0 ? (
                <Button color='gray' onClick={useDefaults} size='1' variant='soft'>
                  {t('deviceSpeed.reset')}
                </Button>
              ) : null}
            </>
          )}
          <button
            aria-expanded={detailsOpen}
            className='ml-auto flex items-center gap-0.5 text-xs font-semibold text-(--accent-11) hover:underline'
            data-sn-enabled
            onClick={() => setDetailsOpen(!detailsOpen)}
            type='button'
          >
            {t('deviceSpeed.moreDetails')}
            <span className={clsx('size-4', detailsOpen ? 'icon-[mdi--chevron-up]' : 'icon-[mdi--chevron-down]')} />
          </button>
        </div>
        {detailsOpen ? (
          <div className='mt-2 flex max-w-sm flex-col gap-3 text-xs'>
            <DetailGroup title={t('deviceSpeed.group.setup')}>
              <dl className='flex flex-col divide-y divide-(--gray-a4)'>
                <Detail label={t('common.emulator')} value={coreDisplayNameMap[core]} />
                <Detail label={t('settings.shader')} value={shaderName} />
                <Detail label={t('deviceSpeed.metric.target')} value={fpsText(shown?.target)} />
              </dl>
            </DetailGroup>
            <DetailGroup title={t('deviceSpeed.group.timing')}>
              <table className='w-full border-collapse tabular-nums'>
                <thead>
                  <tr className='border-b border-(--gray-a6) text-(--gray-11)'>
                    <th>
                      <span className='sr-only'>{t('deviceSpeed.group.timing')}</span>
                    </th>
                    <th className='py-1 pl-3 text-right font-normal'>{t('deviceSpeed.column.usual')}</th>
                    <th className='py-1 pl-3 text-right font-normal'>{t('deviceSpeed.column.slow')}</th>
                    <th className='py-1 pl-3 text-right font-normal'>{t('deviceSpeed.column.worst')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    {
                      label: t('deviceSpeed.metric.frameTime'),
                      values: [shown?.frameP50, shown?.frameP95, shown?.frameMax],
                    },
                    {
                      label: t('deviceSpeed.metric.work'),
                      values: [shown?.workP50, shown?.workP95, shown?.workMax],
                    },
                  ].map(({ label, values }) => (
                    <tr className='border-b border-(--gray-a4) last:border-b-0' key={label}>
                      <td className='py-1 text-(--gray-11)'>{label}</td>
                      {values.map((value, index) => (
                        // The columns only ever change in place, so their place is their identity
                        // eslint-disable-next-line react/no-array-index-key
                        <td className='py-1 pl-3 text-right' key={index}>
                          {msText(value)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </DetailGroup>
            <DetailGroup title={t('deviceSpeed.group.counts')}>
              <dl className='flex flex-col divide-y divide-(--gray-a4)'>
                <Detail label={t('deviceSpeed.metric.frames')} value={countText(shown?.frames)} />
                <Detail label={t('deviceSpeed.metric.overBudget')} value={countText(shown?.overBudget)} />
                <Detail label={t('deviceSpeed.metric.draws')} value={countText(shown?.draws)} />
              </dl>
            </DetailGroup>
          </div>
        ) : null}
      </div>
    </div>
  )
}
