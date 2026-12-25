import { clsx } from 'clsx'
import { type ReactNode, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { isAlwaysFullscreen } from '#@/constants/preference.ts'
import type { GameRotation } from '#@/emulator/rotate-game.ts'
import { GameOverlayVolume } from '#@/pages/library/components/emulator-portal/game-overlay/game-overlay-volume.tsx'
import { useGameRotation } from '#@/pages/library/hooks/use-game-rotation.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { usePerfOverlay } from '#@/pages/library/hooks/use-perf-overlay.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import type { PauseMenuAction } from './pause-menu.tsx'

// What every game's pause menu has alike, a game on this device's and one on the server's: the ways out, and the
// settings page's volume, switches and layout. Each menu brings only what's its own: how a snapshot is taken and the
// game ended, and the settings only one of them has

// A setting's row, the width of the page: its name on the left and its switch on the right
const switchRow =
  'flex min-h-12 w-full items-center gap-3 rounded-xl border border-solid border-white/25 bg-black/30 px-4 text-white transition-colors hover:bg-white/15'
/** The settings page's column, as every menu lays it out */
export const menuSettingsPage = 'flex w-full flex-col gap-6 [@media(max-height:420px)]:gap-4'
const rowFocusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '12px' })

/**
 * The ways out of a game, by the same rule wherever it runs. A snapshot is kept on the way: with snapshots taken as the
 * game is played (Settings), that's the one way, as leaving without one would still leave those; with them off, the
 * player chooses. A linked game has no snapshots, and keeps only its own save. A snapshot that fails is said, and the
 * game goes on, to be left without one if the player chooses. One exit at a time, and none while the menu is `busy`;
 * `setBusy`, when given, is told while one is under way
 */
export function useExitActions({
  busy = false,
  exit,
  linked,
  saveSnapshot,
  setBusy,
}: {
  /** Something else under way in the menu, such as a snapshot being taken, which an exit waits for */
  busy?: boolean
  exit: () => Promise<void>
  linked: boolean
  saveSnapshot: () => Promise<unknown>
  setBusy?: (busy: boolean) => void
}): PauseMenuAction[] {
  const { t } = useTranslation()
  const { preference } = usePreference()
  const notify = useNotice()
  const exiting = useRef(false)

  async function run(saving: boolean) {
    if (exiting.current || busy) {
      return
    }
    exiting.current = true
    setBusy?.(true)
    try {
      if (saving) {
        try {
          await saveSnapshot()
        } catch {
          notify(t('emulator.snapshotFailed'))
          return
        }
      }
      await exit()
    } finally {
      exiting.current = false
      setBusy?.(false)
    }
  }

  const saveAndExit: PauseMenuAction = {
    icon: 'icon-[mdi--content-save-move]',
    label: t('pauseMenu.saveAndExit'),
    onClick: () => run(true),
    testId: 'pause-save-exit',
  }
  const exitNow: PauseMenuAction = {
    icon: 'icon-[mdi--exit-to-app]',
    label: linked ? t('common.exit') : t('pauseMenu.exitWithoutSaving'),
    onClick: () => run(false),
    testId: 'pause-exit-now',
  }
  if (linked) {
    return [exitNow]
  }
  if (preference.emulator.autoSaveInterval > 0) {
    return [saveAndExit]
  }
  return [saveAndExit, exitNow]
}

/** A setting's switch, a row the width of its place, in the style of the menu's buttons */
export function MenuSwitch({
  checked,
  icon,
  label,
  onToggle,
  testId,
}: Readonly<{ checked: boolean; icon: string; label: string; onToggle: () => void; testId?: string }>) {
  return (
    <div className='flex'>
      <button
        aria-checked={checked}
        className={switchRow}
        data-sn-enabled
        data-sn-focus-style={rowFocusStyle}
        data-testid={testId}
        onClick={onToggle}
        role='switch'
        type='button'
      >
        <span className={clsx('size-5', icon)} />
        <span className='flex-1 text-left text-[15px]'>{label}</span>
        <span
          className={clsx(
            'relative h-5 w-9 shrink-0 rounded-full transition-colors',
            checked ? 'bg-white' : 'bg-white/25',
          )}
        >
          <span
            className={clsx(
              'absolute top-0.5 size-4 rounded-full transition-all',
              checked ? 'left-4.5 bg-black' : 'left-0.5 bg-white',
            )}
          />
        </span>
      </button>
    </div>
  )
}

/** The performance overlay's switch: this device's own, like the volume */
export function PerfOverlaySwitch() {
  const { t } = useTranslation()
  const [enabled, setEnabled] = usePerfOverlay()
  return (
    <MenuSwitch
      checked={enabled}
      icon='icon-[mdi--speedometer]'
      label={t('settings.performanceOverlay')}
      onToggle={() => setEnabled(!enabled)}
    />
  )
}

/** Fullscreen's switch, where the browser can go fullscreen and the app doesn't fill the screen as it is */
export function FullscreenSwitch({
  fullscreen,
  onToggle,
  testId,
}: Readonly<{ fullscreen: boolean; onToggle: () => void; testId?: string }>) {
  const { t } = useTranslation()
  if (!globalThis.document?.fullscreenEnabled || isAlwaysFullscreen()) {
    return null
  }
  return (
    <MenuSwitch
      checked={fullscreen}
      icon={fullscreen ? 'icon-[mdi--fullscreen-exit]' : 'icon-[mdi--fullscreen]'}
      label={t('emulator.fullscreen')}
      onToggle={onToggle}
      testId={testId}
    />
  )
}

// A choice of one of several, in the style of the settings page's tabs
export const choiceClass =
  'h-9 rounded-full border border-solid px-4 text-sm transition-colors aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-black border-white/40 text-white/90 hover:bg-white/15'

/**
 * How a DS game's picture is turned on this device, for games held on their side like a book: a choice of three, kept
 * for this game alone (`gameKey`) and applied at once. The same in every menu: a game on this device turns its own
 * picture, and a game joined or on the server the picture it's sent, for this player only
 */
export function GameRotationChoice({ gameKey }: Readonly<{ gameKey: string }>) {
  const { t } = useTranslation()
  const [rotation, setRotation] = useGameRotation(gameKey)
  const choices: { label: string; value: GameRotation }[] = [
    { label: t('pauseMenu.rotateOff'), value: 'none' },
    { label: t('pauseMenu.rotateLeft'), value: 'left' },
    { label: t('pauseMenu.rotateRight'), value: 'right' },
  ]
  return (
    <fieldset
      className='game-overlay-peek-dim m-0 flex min-w-0 flex-col gap-2 border-0 p-0'
      data-testid='game-rotation'
    >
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

/**
 * The settings page's own settings, laid out alike in every menu: the volume, the shader, whatever else the game has
 * (`children`), then the performance overlay and fullscreen side by side where there's room, with the game's numbers
 * (`details`) under them while the overlay is on. All but the shader fade back while it's being looked at
 */
export function MenuSettings({
  children,
  details,
  fullscreen,
  shader,
}: Readonly<{ children?: ReactNode; details?: ReactNode; fullscreen: ReactNode; shader?: ReactNode }>) {
  const { t } = useTranslation()
  const [perfOverlay] = usePerfOverlay()
  return (
    <>
      <section className='game-overlay-peek-dim flex flex-col gap-2'>
        <h3 className='text-sm font-semibold tracking-wide text-white/70 uppercase'>{t('emulator.volume')}</h3>
        <div className='flex'>
          <GameOverlayVolume />
        </div>
      </section>
      {shader}
      {children}
      <section className='game-overlay-peek-dim flex flex-col gap-2'>
        <div className='grid gap-2 lg:grid-cols-2'>
          <PerfOverlaySwitch />
          {fullscreen}
        </div>
        {perfOverlay ? details : null}
      </section>
    </>
  )
}
