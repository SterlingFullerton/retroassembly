import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { coreOptionsMap } from '#@/constants/core.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { usePerfOverlay } from '#@/pages/library/hooks/use-perf-overlay.ts'
import { GameOverlayDiscs } from './game-overlay-discs.tsx'
import { GameOverlayEmulatorOptions } from './game-overlay-emulator-options.tsx'
import { GameOverlayShader } from './game-overlay-shader.tsx'
import { GameOverlayVolume } from './game-overlay-volume.tsx'
import { PerfDetails } from './perf-details.tsx'

// The pause menu's settings page, in two parts: how the game sounds and looks on this device, and its emulator's
// options, which apply after a restart that carries on where the game is. Back, the pause key or the gamepad's back
// button return to the menu

// A setting's row, the width of the page: its name on the left and its switch on the right
const switchRow =
  'flex min-h-12 w-full items-center gap-3 rounded-xl border border-solid border-white/25 bg-black/30 px-4 text-white transition-colors hover:bg-white/15'
const rowFocusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '12px' })
const tabClass =
  'h-9 rounded-full border border-solid px-4 text-sm transition-colors aria-selected:border-white aria-selected:bg-white aria-selected:text-black border-white/40 text-white/90 hover:bg-white/15'

/** The performance overlay's switch, in the style of the menu's buttons: this device's own, like the volume */
export function PerfOverlaySwitch() {
  const { t } = useTranslation()
  const [enabled, setEnabled] = usePerfOverlay()

  return (
    <div className='flex'>
      <button
        aria-checked={enabled}
        className={switchRow}
        data-sn-enabled
        data-sn-focus-style={rowFocusStyle}
        onClick={() => setEnabled(!enabled)}
        role='switch'
        type='button'
      >
        <span className='icon-[mdi--speedometer] size-5' />
        <span className='flex-1 text-left text-[15px]'>{t('settings.performanceOverlay')}</span>
        <span
          className={clsx(
            'relative h-5 w-9 shrink-0 rounded-full transition-colors',
            enabled ? 'bg-white' : 'bg-white/25',
          )}
        >
          <span
            className={clsx(
              'absolute top-0.5 size-4 rounded-full transition-all',
              enabled ? 'left-4.5 bg-black' : 'left-0.5 bg-white',
            )}
          />
        </span>
      </button>
    </div>
  )
}

/** The switch, and the game's numbers under it while it's on */
function GameOverlayPerf() {
  const [enabled] = usePerfOverlay()

  return (
    <section className='game-overlay-peek-dim flex flex-col gap-2'>
      <PerfOverlaySwitch />
      {enabled ? <PerfDetails /> : null}
    </section>
  )
}

/** A switch in the style of the performance overlay's, for going fullscreen where the browser can */
function GameOverlayFullscreen() {
  const { t } = useTranslation()
  const { isFullscreen, toggleFullscreen } = useSession()
  if (!globalThis.document?.fullscreenEnabled) {
    return null
  }
  return (
    <section className='game-overlay-peek-dim flex'>
      <button
        aria-checked={isFullscreen}
        className={switchRow}
        data-sn-enabled
        data-sn-focus-style={rowFocusStyle}
        onClick={toggleFullscreen}
        role='switch'
        type='button'
      >
        <span className={clsx('size-5', isFullscreen ? 'icon-[mdi--fullscreen-exit]' : 'icon-[mdi--fullscreen]')} />
        <span className='flex-1 text-left text-[15px]'>{t('emulator.fullscreen')}</span>
        <span
          className={clsx(
            'relative h-5 w-9 shrink-0 rounded-full transition-colors',
            isFullscreen ? 'bg-white' : 'bg-white/25',
          )}
        >
          <span
            className={clsx(
              'absolute top-0.5 size-4 rounded-full transition-all',
              isFullscreen ? 'left-4.5 bg-black' : 'left-0.5 bg-white',
            )}
          />
        </span>
      </button>
    </section>
  )
}

/** How the game sounds and looks on this device: the volume, the shader, the disc, the performance overlay and
 * fullscreen */
function DeviceSettings() {
  const { t } = useTranslation()
  return (
    <>
      <section className='game-overlay-peek-dim flex flex-col gap-2'>
        <h3 className='text-sm font-semibold tracking-wide text-white/70 uppercase'>{t('emulator.volume')}</h3>
        <div className='flex'>
          <GameOverlayVolume />
        </div>
      </section>
      <GameOverlayShader />
      <GameOverlayDiscs />
      <div className='grid gap-2 lg:grid-cols-2'>
        <GameOverlayPerf />
        <GameOverlayFullscreen />
      </div>
    </>
  )
}

/** The settings page: this device's, and the emulator's options where it has any */
export function GameOverlaySettings() {
  const { t } = useTranslation()
  const { core } = useSession()
  const hasOptions = (coreOptionsMap[core] ?? []).length > 0
  const [tab, setTab] = useState<'device' | 'emulator'>('device')

  return (
    <div className='flex w-full flex-col gap-6 [@media(max-height:420px)]:gap-4'>
      {hasOptions ? (
        <div className='flex gap-2' role='tablist'>
          {(['device', 'emulator'] as const).map((each) => (
            <button
              aria-selected={tab === each}
              className={tabClass}
              data-sn-enabled
              data-sn-focus-style={JSON.stringify({
                backgroundColor: 'rgba(255, 255, 255, 0.3)',
                borderRadius: '18px',
              })}
              key={each}
              onClick={() => setTab(each)}
              role='tab'
              type='button'
            >
              {each === 'device' ? t('pauseMenu.thisDevice') : t('common.emulator')}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'emulator' && hasOptions ? <GameOverlayEmulatorOptions /> : <DeviceSettings />}
    </div>
  )
}
