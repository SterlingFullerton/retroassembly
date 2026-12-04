import { Badge, Button } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { consoles } from '#@/consoles/registry.ts'
import { orderedShaders } from '#@/consoles/shaders.ts'
import type { ConsoleDefinition } from '#@/consoles/types.ts'
import { coreDisplayNameMap } from '#@/constants/core.ts'
import { platformMap } from '#@/constants/platform.ts'
import { getTunedSettings, getTuneSteps, judgePlay, type TestResult, type TuneStep } from '#@/emulator/auto-tune.ts'
import { type FrameBar, frameBars, frameBudget, type FrameSummary } from '#@/emulator/perf.ts'
import type { PictureEdges } from '#@/emulator/picture-edges.ts'
import { getDeviceCoreOptions, useDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { forgetCore, setTestedLevel, useTuneStore } from '#@/pages/library/hooks/use-auto-tune.ts'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { runStressTest } from './run-stress-test.ts'

// How a console runs on this device: a short test of its emulator, run as its games are, and run again a step lower
// each time it can't keep full speed. Where it ends is where the console's games start here. Its window, with a graph
// of its frames under it, and its figures keep their place whether a test runs or not, so nothing moves as one starts
// or ends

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

/** One of the main figures, large, with what it is under it */
function Tile({ label, value }: Readonly<{ label: string; value?: string }>) {
  return (
    <div className='flex flex-col gap-0.5 rounded-lg bg-(--gray-a3) px-3 py-2'>
      <span className='text-2xl font-semibold tabular-nums'>{value ?? '–'}</span>
      <span className='text-xs text-(--gray-11)'>{label}</span>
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
    return applied.length > 0 ? (
      <Badge color='amber'>{t('deviceSpeed.badge.lowered', { count: applied.length })}</Badge>
    ) : (
      <Badge color='green'>{t('deviceSpeed.badge.full')}</Badge>
    )
  }

  // A line under the badge, where there's more to say than it does
  function note() {
    if (testing) {
      // A lowered setting being tried is said; the first try, at the default settings, needs nothing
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

  // While testing, the last second's figures; otherwise the last test's
  const shown = testing ? live : tested?.result
  const shaderOff = (testing && testing !== 'full' ? steps.slice(0, steps.indexOf(testing) + 1) : applied).some(
    ({ shaderOff: off }) => off,
  )
  const shaderName =
    !shader || shaderOff
      ? t('settings.shaderOff')
      : (orderedShaders.find(({ id }) => id === shader)?.name ?? shader.slice(shader.lastIndexOf('/') + 1))

  function fpsText(value?: number) {
    return value === undefined ? undefined : t('deviceSpeed.fpsValue', { fps: Math.round(value) })
  }
  function percentText(value?: number) {
    return value === undefined ? undefined : t('deviceSpeed.percent', { value: Math.round(value * 100) })
  }

  return (
    <div className='flex flex-col gap-4 text-sm'>
      <p className='text-(--gray-11)'>{t('deviceSpeed.note', { name })}</p>

      <div className='flex flex-col gap-4 sm:flex-row sm:items-start'>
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
          <div className='rounded-md bg-(--gray-a3) px-2 py-1.5'>
            <FrameGraph bars={bars} />
          </div>
          <span className='text-xs text-(--gray-11)'>{t('deviceSpeed.graph')}</span>
        </div>

        <div className='flex min-w-0 flex-1 flex-col gap-3'>
          <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
            {badge()}
            <span className='text-xs text-(--gray-11)'>{note()}</span>
          </div>

          <div className='grid max-w-sm grid-cols-2 gap-2'>
            <Tile label={t('deviceSpeed.metric.fps')} value={fpsText(shown?.fps)} />
            <Tile label={t('deviceSpeed.metric.load')} value={percentText(shown?.load)} />
            <Tile label={t('deviceSpeed.metric.low1')} value={fpsText(shown?.low1)} />
            <Tile label={t('deviceSpeed.metric.dropped')} value={countText(shown?.dropped)} />
          </div>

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
                {tested ? (
                  <Button color='gray' onClick={() => forgetCore(core)} size='1' variant='soft'>
                    {t('deviceSpeed.reset')}
                  </Button>
                ) : null}
              </>
            )}
          </div>

          <div>
            <button
              aria-expanded={detailsOpen}
              className='flex items-center gap-0.5 text-xs font-semibold text-(--accent-11) hover:underline'
              data-sn-enabled
              onClick={() => setDetailsOpen(!detailsOpen)}
              type='button'
            >
              {t('deviceSpeed.moreDetails')}
              <span className={clsx('size-4', detailsOpen ? 'icon-[mdi--chevron-up]' : 'icon-[mdi--chevron-down]')} />
            </button>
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
      </div>

      {tested && applied.length > 0 && !failed && !lacksBios && !testing ? (
        <div className='flex flex-col gap-2'>
          <span>{t('deviceSpeed.lowered', { name })}</span>
          <ul className='flex flex-col gap-2 border-l-2 border-(--gray-a5) pl-3'>
            {applied.map((step) => (
              <StepLine key={step.label} step={step} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
