import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getLadder, getRecommended, getTested, isStepTaken, stepId, type TuneStep } from '#@/emulator/auto-tune.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useGameOverlay } from '#@/pages/library/components/emulator-portal/hooks/use-game-overlay.ts'
import {
  getDeviceCoreOptions,
  setDeviceCoreOptions,
  useDeviceSettings,
} from '#@/pages/library/hooks/device-settings.ts'
import { useSpeedTests } from '#@/pages/library/hooks/use-speed-tests.ts'

// The settings that can help a game that runs slowly, in the pause menu: its emulator's steps (see auto-tune.ts), each
// with what lowering it costs, and marked when the console's speed test recommends it. Those picked wait, as the
// emulator's options do, until Restart now, which keeps them on this device and restarts the game where it is. The
// shader isn't among them: it's changed at once, under This device

const focusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '12px' })
const pillFocusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '18px' })
const pill =
  'flex h-10 shrink-0 items-center gap-2 rounded-full border border-solid px-4 text-sm transition-colors disabled:opacity-50'

export function GameOverlayPerformance() {
  const { t } = useTranslation()
  const { core, restarting, restartInPlace } = useSession()
  const { hide } = useGameOverlay()
  const device = useDeviceSettings()
  const tests = useSpeedTests()
  // Each step picked to change, by its id: whether it's to be lowered
  const [pending, setPending] = useState<Record<string, boolean>>({})

  const options = getDeviceCoreOptions(core, device)
  const steps = getLadder(core)
  const recommended = new Set(
    getRecommended(
      getTested(tests, core),
      steps.filter((step) => !isStepTaken(step, options)),
    ).map((step) => stepId(step)),
  )
  const changed = Object.keys(pending).length

  function toggle(step: TuneStep) {
    const id = stepId(step)
    const kept = isStepTaken(step, options)
    setPending((before) => {
      if (id in before) {
        return Object.fromEntries(Object.entries(before).filter(([each]) => each !== id))
      }
      return { ...before, [id]: !kept }
    })
  }

  async function restart() {
    await restartInPlace(() => {
      const changes: Record<string, string | undefined> = {}
      for (const step of steps) {
        const lowered = pending[stepId(step)]
        if (lowered !== undefined) {
          for (const [name, value] of Object.entries(step.coreOptions ?? {})) {
            changes[name] = lowered ? value : undefined
          }
        }
      }
      setDeviceCoreOptions(core, changes)
      return Promise.resolve()
    })
    setPending({})
    await hide()
  }

  return (
    <section className='@container flex flex-col gap-3'>
      <p className='text-sm text-white/65'>{t('pauseMenu.performanceNote')}</p>
      <div className='grid grid-cols-1 gap-2 @2xl:grid-cols-2'>
        {steps.map((step) => {
          const id = stepId(step)
          const lowered = pending[id] ?? isStepTaken(step, options)
          return (
            <button
              aria-label={t(`deviceSpeed.change.${step.label}`)}
              aria-pressed={lowered}
              className={clsx(
                'flex min-h-14 items-center gap-3 rounded-xl border border-solid px-3 py-2 text-left transition-colors hover:bg-white/15',
                lowered ? 'border-white bg-white/10' : 'border-white/25',
              )}
              data-sn-enabled
              data-sn-focus-style={focusStyle}
              data-testid='pause-performance-step'
              key={id}
              onClick={() => toggle(step)}
              type='button'
            >
              <span
                className={clsx(
                  'size-5 shrink-0',
                  lowered ? 'icon-[mdi--checkbox-marked]' : 'icon-[mdi--checkbox-blank-outline] text-white/60',
                )}
              />
              <span className='flex min-w-0 flex-1 flex-col'>
                <span className='flex flex-wrap items-center gap-x-2 text-sm'>
                  {t(`deviceSpeed.change.${step.label}`)}
                  {recommended.has(id) ? (
                    <span className='rounded-full bg-(--amber-9) px-2 text-xs font-medium text-black'>
                      {t('deviceSpeed.recommended')}
                    </span>
                  ) : null}
                  {id in pending ? <span className='inline-block size-1.5 rounded-full bg-(--accent-9)' /> : null}
                </span>
                <span className='text-xs text-white/65'>{t(`deviceSpeed.effect.${step.label}`)}</span>
              </span>
            </button>
          )
        })}
      </div>
      {/* Kept in sight at the foot of the panel while there are changes, as the emulator's options keep theirs */}
      {changed > 0 ? (
        <div className='sticky bottom-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-neutral-800 p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]'>
          <p className='min-w-48 flex-1 text-sm'>{t('pauseMenu.restartToApply')}</p>
          <div className='flex gap-2'>
            <button
              className={clsx(pill, 'border-white/40 text-white hover:bg-white/15')}
              data-sn-enabled
              data-sn-focus-style={pillFocusStyle}
              disabled={restarting}
              onClick={() => setPending({})}
              type='button'
            >
              {t('pauseMenu.undoChanges')}
            </button>
            <button
              className={clsx(pill, 'border-white bg-white text-black hover:bg-white/85')}
              data-sn-enabled
              data-sn-focus-style={pillFocusStyle}
              data-testid='pause-restart-with-performance'
              disabled={restarting}
              onClick={restart}
              type='button'
            >
              {restarting ? <span className='icon-[svg-spinners--180-ring] size-4' /> : null}
              {restarting ? t('pauseMenu.restarting') : t('pauseMenu.restartNow')}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
