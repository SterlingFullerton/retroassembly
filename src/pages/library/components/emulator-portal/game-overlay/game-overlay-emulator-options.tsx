import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { coreDisplayNameMap, coreOptionsMap } from '#@/constants/core.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useGameOverlay } from '#@/pages/library/components/emulator-portal/hooks/use-game-overlay.ts'
import { OptionDiagram } from '#@/pages/library/components/option-diagram.tsx'
import { resetDeviceCoreOptions, useDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'

// The emulator's options in the pause menu, the same as Settings, Consoles has them for this console: each changed here
// waits, marked, until Restart now, which keeps them and restarts the game where it is with them (see restartInPlace).
// An emulator only reads most of its options as it starts. Left without restarting, the changes are let go

const arrowButton =
  'flex size-9 shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15'
const arrowFocusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '18px' })
const pill =
  'flex h-10 shrink-0 items-center gap-2 rounded-full border border-solid px-4 text-sm transition-colors disabled:opacity-50'

export function GameOverlayEmulatorOptions() {
  const { t } = useTranslation()
  const { core, restarting, restartInPlace } = useSession()
  const { preference, update } = usePreference()
  const { hide } = useGameOverlay()
  const [pending, setPending] = useState<Record<string, string>>({})

  const coreName = core
  const options = coreOptionsMap[coreName] ?? []
  const saved = preference.emulator.core[coreName]
  const changed = Object.keys(pending).length
  // Options changed on this device, which can be put back to the app's defaults
  const changedHere = Object.keys(useDeviceSettings().core[coreName] ?? {}).length > 0

  async function resetToDefaults() {
    setPending({})
    await restartInPlace(() => {
      resetDeviceCoreOptions(coreName)
      return Promise.resolve()
    })
    await hide()
  }

  function valueOf(name: string, defaultOption: string | undefined, choices: string[]) {
    return pending[name] ?? saved?.[name] ?? defaultOption ?? choices[0]
  }

  /** Steps an option to its next or previous value, wrapping round; back at the kept value, it's no longer a change */
  function step(name: string, by: number) {
    const option = options.find((each) => each.name === name)
    if (!option) {
      return
    }
    const choices = option.options
    const current = valueOf(name, option.defaultOption, choices)
    const next = choices[(choices.indexOf(current) + by + choices.length) % choices.length]
    const kept = saved?.[name] ?? option.defaultOption ?? choices[0]
    setPending((before) => {
      const after = { ...before }
      if (next === kept) {
        delete after[name]
      } else {
        after[name] = next
      }
      return after
    })
  }

  async function restart() {
    await restartInPlace(async () => {
      await update({ emulator: { core: { [coreName]: pending } } })
    })
    setPending({})
    await hide()
  }

  return (
    <section className='@container flex flex-col gap-3'>
      <p className='text-sm text-white/65'>
        {t('pauseMenu.emulatorOptionsNote', { emulator: coreDisplayNameMap[coreName] })}
      </p>

      {/* Each option's name, and its value between buttons that step through the choices: two columns where there's room */}
      <div className='grid grid-cols-1 gap-x-6 @2xl:grid-cols-2'>
        {options.map(({ defaultOption, diagrams, labels, name, options: choices, title }) => {
          const value = valueOf(name, defaultOption, choices)
          const isChanged = name in pending
          return (
            <div className='flex min-h-12 items-center gap-2 border-b border-white/10 py-1' key={name}>
              <span className='min-w-0 flex-1 text-sm break-words'>{title || name}</span>
              <button
                aria-label={t('pauseMenu.previousValue', { name: title || name })}
                className={arrowButton}
                data-sn-enabled
                data-sn-focus-style={arrowFocusStyle}
                onClick={() => step(name, -1)}
                type='button'
              >
                <span className='icon-[mdi--chevron-left] size-5' />
              </button>
              <span
                aria-live='polite'
                className={clsx(
                  'flex shrink-0 items-center justify-center gap-2 text-sm',
                  diagrams ? 'w-40' : 'w-28',
                  isChanged ? 'font-semibold text-white' : 'text-white/75',
                )}
                title={labels?.[value] ?? value}
              >
                {diagrams?.[value] ? <OptionDiagram diagram={diagrams[value]} /> : null}
                <span className='truncate'>{labels?.[value] ?? value}</span>
                {isChanged ? <span className='inline-block size-1.5 shrink-0 rounded-full bg-(--accent-9)' /> : null}
              </span>
              <button
                aria-label={t('pauseMenu.nextValue', { name: title || name })}
                className={arrowButton}
                data-sn-enabled
                data-sn-focus-style={arrowFocusStyle}
                onClick={() => step(name, 1)}
                type='button'
              >
                <span className='icon-[mdi--chevron-right] size-5' />
              </button>
            </div>
          )
        })}
      </div>
      {changedHere && changed === 0 ? (
        <div className='flex'>
          <button
            className={clsx(pill, 'border-white/40 text-white hover:bg-white/15')}
            data-sn-enabled
            data-sn-focus-style={arrowFocusStyle}
            disabled={restarting}
            onClick={resetToDefaults}
            type='button'
          >
            {restarting ? <span className='icon-[svg-spinners--180-ring] size-4' /> : null}
            {t('settings.resetToDefaults')}
          </button>
        </div>
      ) : null}
      {/* Kept in sight at the foot of the panel while there are changes, wherever in the list they were made */}
      {changed > 0 ? (
        <div className='sticky bottom-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-neutral-800 p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]'>
          <p className='min-w-48 flex-1 text-sm'>{t('pauseMenu.restartToApply')}</p>
          <div className='flex gap-2'>
            <button
              className={clsx(pill, 'border-white/40 text-white hover:bg-white/15')}
              data-sn-enabled
              data-sn-focus-style={arrowFocusStyle}
              disabled={restarting}
              onClick={() => setPending({})}
              type='button'
            >
              {t('pauseMenu.undoChanges')}
            </button>
            <button
              className={clsx(pill, 'border-white bg-white text-black hover:bg-white/85')}
              data-sn-enabled
              data-sn-focus-style={arrowFocusStyle}
              data-testid='pause-restart-with-options'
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
