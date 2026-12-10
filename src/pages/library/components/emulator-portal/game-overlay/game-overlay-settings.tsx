import { useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveConsole } from '#@/consoles/registry.ts'
import { coreOptionsMap } from '#@/constants/core.ts'
import { getLadder } from '#@/emulator/auto-tune.ts'
import { isLinked, subscribeLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import type { GameRotation } from '#@/emulator/rotate-game.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { FullscreenSwitch, MenuSettings, menuSettingsPage } from '#@/pages/library/components/pause-menu/menu-parts.tsx'
import { useGameRotation } from '#@/pages/library/hooks/use-game-rotation.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { GameOverlayDiscs } from './game-overlay-discs.tsx'
import { GameOverlayEmulatorOptions } from './game-overlay-emulator-options.tsx'
import { GameOverlayPerformance } from './game-overlay-performance.tsx'
import { GameOverlayShader } from './game-overlay-shader.tsx'
import { PerfDetails } from './perf-details.tsx'

// The pause menu's settings page, in up to three parts: how the game sounds and looks on this device, the settings
// that can help when it runs slowly, and its emulator's options. The last two apply after a restart that carries on
// where the game is. Back, the pause key or the gamepad's back
// button return to the menu

const tabClass =
  'h-9 rounded-full border border-solid px-4 text-sm transition-colors aria-selected:border-white aria-selected:bg-white aria-selected:text-black border-white/40 text-white/90 hover:bg-white/15'
// The same, for a choice of one of several
const choiceClass =
  'h-9 rounded-full border border-solid px-4 text-sm transition-colors aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-black border-white/40 text-white/90 hover:bg-white/15'

/** Fullscreen's switch, for the page the game is on */
function GameOverlayFullscreen() {
  const { isFullscreen, toggleFullscreen } = useSession()
  return <FullscreenSwitch fullscreen={isFullscreen} onToggle={toggleFullscreen} />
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

/** How the game sounds and looks on this device: the shared settings, with the shader, the DS's turning and the disc */
function DeviceSettings() {
  const { core } = useSession()
  const rom = useRom()
  // Only the DS has games held on their side
  const turnable = rom ? resolveConsole(rom.platform, core).controls === 'ds' : false
  return (
    <MenuSettings details={<PerfDetails />} fullscreen={<GameOverlayFullscreen />} shader={<GameOverlayShader />}>
      {turnable ? <GameOverlayRotation /> : null}
      <GameOverlayDiscs />
    </MenuSettings>
  )
}

/** The settings page: this device's, and the emulator's performance settings and options where it has any */
export function GameOverlaySettings() {
  const { t } = useTranslation()
  const { core } = useSession()
  // Not in a linked game: an option changed restarts the game where it is, which the other consoles can't follow
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  const hasOptions = (coreOptionsMap[core] ?? []).length > 0 && !linked
  const hasSteps = getLadder(core).length > 0 && !linked
  const [tab, setTab] = useState<'device' | 'emulator' | 'performance'>('device')
  const tabs = [
    { label: t('pauseMenu.thisDevice'), shown: true, value: 'device' },
    { label: t('pauseMenu.performance'), shown: hasSteps, value: 'performance' },
    { label: t('common.emulator'), shown: hasOptions, value: 'emulator' },
  ] as const
  let panel = <DeviceSettings />
  if (tab === 'performance' && hasSteps) {
    panel = <GameOverlayPerformance />
  } else if (tab === 'emulator' && hasOptions) {
    panel = <GameOverlayEmulatorOptions />
  }

  return (
    <div className={menuSettingsPage}>
      {hasOptions || hasSteps ? (
        <div className='flex flex-wrap gap-2' role='tablist'>
          {tabs
            .filter(({ shown }) => shown)
            .map(({ label, value }) => (
              <button
                aria-selected={tab === value}
                className={tabClass}
                data-sn-enabled
                data-sn-focus-style={JSON.stringify({
                  backgroundColor: 'rgba(255, 255, 255, 0.3)',
                  borderRadius: '18px',
                })}
                key={value}
                onClick={() => setTab(value)}
                role='tab'
                type='button'
              >
                {label}
              </button>
            ))}
        </div>
      ) : null}
      {panel}
    </div>
  )
}
