import { clsx } from 'clsx'
import { useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveConsole } from '#@/consoles/registry.ts'
import { coreOptionsMap } from '#@/constants/core.ts'
import { isAlwaysFullscreen } from '#@/constants/preference.ts'
import { isLinked, subscribeLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import type { GameRotation } from '#@/emulator/rotate-game.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useGameRotation } from '#@/pages/library/hooks/use-game-rotation.ts'
import { usePerfOverlay } from '#@/pages/library/hooks/use-perf-overlay.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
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
// The same, for a choice of one of several
const choiceClass =
  'h-9 rounded-full border border-solid px-4 text-sm transition-colors aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-black border-white/40 text-white/90 hover:bg-white/15'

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

/** A switch in the style of the performance overlay's, for going fullscreen where the browser can */
function GameOverlayFullscreen() {
  const { t } = useTranslation()
  const { isFullscreen, toggleFullscreen } = useSession()
  // Nothing to switch where the browser can't, or where the app fills the screen as it is
  if (!globalThis.document?.fullscreenEnabled || isAlwaysFullscreen()) {
    return null
  }
  return (
    <div className='flex'>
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
    </div>
  )
}

/**
 * How a DS game's picture is turned on this device, for games held on their side like a book: a choice of three, kept
 * for this game alone and applied at once
 */
function GameOverlayRotation() {
  const { t } = useTranslation()
  const rom = useRom()
  const [rotation, setRotation] = useGameRotation(rom?.id)
  const choices: { label: string; value: GameRotation }[] = [
    { label: t('pauseMenu.rotateOff'), value: 'none' },
    { label: t('pauseMenu.rotateLeft'), value: 'left' },
    { label: t('pauseMenu.rotateRight'), value: 'right' },
  ]
  return (
    <fieldset className='game-overlay-peek-dim m-0 flex min-w-0 flex-col gap-2 border-0 p-0'>
      <legend className='mb-2 p-0 text-sm font-semibold tracking-wide text-white/70 uppercase'>
        {t('pauseMenu.rotate')}
      </legend>
      <div className='flex flex-wrap gap-2'>
        {choices.map(({ label, value }) => (
          <button
            aria-pressed={rotation === value}
            className={choiceClass}
            data-sn-enabled
            data-sn-focus-style={JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '18px' })}
            key={value}
            onClick={() => setRotation(value)}
            type='button'
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** How the game sounds and looks on this device: the volume, the shader, the disc, the performance overlay and
 * fullscreen */
function DeviceSettings() {
  const { t } = useTranslation()
  const [perfOverlay] = usePerfOverlay()
  const { core } = useSession()
  const rom = useRom()
  // Only the DS has games held on their side
  const turnable = rom ? resolveConsole(rom.platform, core).controls === 'ds' : false
  return (
    <>
      <section className='game-overlay-peek-dim flex flex-col gap-2'>
        <h3 className='text-sm font-semibold tracking-wide text-white/70 uppercase'>{t('emulator.volume')}</h3>
        <div className='flex'>
          <GameOverlayVolume />
        </div>
      </section>
      <GameOverlayShader />
      {turnable ? <GameOverlayRotation /> : null}
      <GameOverlayDiscs />
      {/* The two switches side by side where there's room, and the game's numbers across the whole width under them */}
      <section className='game-overlay-peek-dim flex flex-col gap-2'>
        <div className='grid gap-2 lg:grid-cols-2'>
          <PerfOverlaySwitch />
          <GameOverlayFullscreen />
        </div>
        {perfOverlay ? <PerfDetails /> : null}
      </section>
    </>
  )
}

/** The settings page: this device's, and the emulator's options where it has any */
export function GameOverlaySettings() {
  const { t } = useTranslation()
  const { core } = useSession()
  // Not in a linked game: an option changed restarts the game where it is, which the other consoles can't follow
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  const hasOptions = (coreOptionsMap[core] ?? []).length > 0 && !linked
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
