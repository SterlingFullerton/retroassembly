import { delay } from 'es-toolkit'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { getNASStatePicture, listNASStates, loadNASState, type NASState, saveNASState } from '#@/emulator/nas-games.ts'
import type { PadKeys } from '#@/input/pad.ts'
import { GameInputMessageItem } from '#@/pages/library/components/emulator-portal/game-overlay/game-input-message-item.tsx'
import { GuestLookPicker } from '#@/pages/library/components/emulator-portal/game-overlay/guest-look-picker.tsx'
import { PadView } from '#@/pages/library/components/emulator-portal/game-overlay/keyboard-pad.tsx'
import {
  FullscreenSwitch,
  GameRotationChoice,
  MenuSettings,
  menuSettingsPage,
  useExitActions,
} from '#@/pages/library/components/pause-menu/menu-parts.tsx'
import {
  FitToWidth,
  focusPauseMenu,
  PauseMenu,
  type PauseMenuAction,
  type PauseMenuPage,
} from '#@/pages/library/components/pause-menu/pause-menu.tsx'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { useGamepads } from '#@/pages/library/hooks/use-gamepads.ts'
import { useKeyboardMapping } from '#@/pages/library/hooks/use-keyboard-mapping.ts'
import { useKeyboardHints } from '#@/pages/library/hooks/use-touch-controls.ts'
import { offCancel, onCancel } from '#@/pages/library/utils/spatial-navigation.ts'
import { inFullscreen, onFullscreenChange, toggleFullscreen } from '#@/utils/client/fullscreen.ts'
import { ServerShaderPicker } from './server-shader.tsx'

// The pause menu of a game on the server: the same menu as a game on this device's, which pauses the game for everyone
// in it while it's open. Its save states are the server's own, kept for whoever started the game: the server's
// emulators are other builds than the browser's, and their states don't load in each other

/** Fullscreen's switch, for the page the game is on: the whole page goes fullscreen, the game with it */
function PageFullscreen() {
  const fullscreen = useSyncExternalStore(onFullscreenChange, inFullscreen, () => false)
  return <FullscreenSwitch fullscreen={fullscreen} onToggle={toggleFullscreen} testId='nas-fullscreen' />
}

/** The menu's pages, opened and left as a game on this device's are: a gamepad's back button goes back from a page,
 * and closes the menu from the menu */
function useMenuPages(onClose: () => void) {
  const [page, setPage] = useState<PauseMenuPage>('main')

  async function open(next: Exclude<PauseMenuPage, 'main'>) {
    setPage(next)
    await delay(0)
    focusPauseMenu(next)
  }

  async function back() {
    const from = page
    setPage('main')
    await delay(0)
    focusPauseMenu('main', from)
  }

  useEffect(() => {
    onCancel(page === 'main' ? onClose : back)
    return offCancel
  })

  return { back, open, page }
}

/** The Controls page of a game joined: the pause key, and the console's controller drawn as the keys that play it */
function JoinedControls({ pad }: Readonly<{ pad?: PadKeys }>) {
  const { t } = useTranslation()
  const keyboard = useKeyboardMapping()
  const { connected } = useGamepads()
  const keyboardHints = useKeyboardHints()
  return (
    <>
      {keyboardHints ? (
        <div className='flex flex-wrap gap-x-4 gap-y-2 text-sm'>
          <GameInputMessageItem keyNames={[keyboard.$pause]}>{t('emulator.pause')}</GameInputMessageItem>
        </div>
      ) : null}
      {pad && !connected && keyboardHints ? (
        <div>
          <FitToWidth>
            <PadView pad={pad} />
          </FitToWidth>
        </div>
      ) : null}
    </>
  )
}

/** The server's save states as pictures: choosing one loads it and resumes */
function ServerStates({
  code,
  onLoaded,
  states,
}: Readonly<{ code: string; onLoaded: () => void; states: NASState[] | undefined }>) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  // Saved times as the game's own snapshots show them
  const { formatSavedAt } = useDate()

  async function load(state: NASState) {
    setFailed(false)
    try {
      await loadNASState(code, state.id)
      onLoaded()
    } catch {
      setFailed(true)
    }
  }

  if (states === undefined) {
    return <span className='icon-[svg-spinners--180-ring] size-6 self-center' />
  }
  return (
    <div className='flex flex-col gap-3' data-testid='nas-states'>
      {failed ? (
        <p className='text-sm text-[#ffc46b]' role='alert'>
          {t('error.loadSnapshotFailed')}
        </p>
      ) : null}
      {states.length === 0 ? (
        <div className='flex items-center justify-center gap-2 py-6 text-sm text-neutral-400'>
          <span className='icon-[mdi--database-outline] text-xl' />
          {t('empty.noSavedStates')}
        </div>
      ) : (
        <div className='grid grid-cols-2 gap-3'>
          {states.map((state) => (
            <button
              className='flex min-w-0 flex-col gap-1.5 rounded-lg p-1.5 text-left outline-none hover:bg-white/10 focus:bg-(--accent-9)'
              data-sn-enabled
              data-sn-focus-style={JSON.stringify({ opacity: 0 })}
              key={state.id}
              onClick={() => load(state)}
              type='button'
            >
              <img
                alt=''
                className='aspect-4/3 w-full rounded-md bg-black object-contain'
                src={getNASStatePicture(code, state.id)}
              />
              <span className='px-1 text-xs'>{formatSavedAt(state.created)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ServerPauseMenu({
  code,
  linked,
  onClose,
  onEnd,
  onLeave,
  pad,
  platform,
  players,
  rotationKey,
  startedHere,
  title,
}: Readonly<{
  code: string
  /** A console of a linked pair: two consoles can't be put back in step, so there are no snapshots */
  linked: boolean
  onClose: () => void
  /** Ends the game for everyone in it */
  onEnd: () => Promise<void>
  onLeave: () => Promise<void>
  /** The console's controller with the keys that play it, drawn in Controls on a computer */
  pad?: PadKeys
  /** The game's console, whose shader it shows */
  platform?: string
  players?: number
  /** What a DS game's turning is kept under on this device: its picture can be turned, for this player alone */
  rotationKey?: string
  startedHere: boolean
  title: string
}>) {
  const { t } = useTranslation()
  const [states, setStates] = useState<NASState[]>()
  const { back, open, page } = useMenuPages(onClose)

  async function reloadStates() {
    try {
      setStates(await listNASStates(code))
    } catch {
      setStates([])
    }
  }

  // The saves are counted as the menu opens, and the focus starts on Resume
  useEffect(() => {
    let stopped = false
    async function count() {
      if (linked) {
        return
      }
      let found: NASState[] = []
      try {
        found = await listNASStates(code)
      } catch {
        // None to show
      }
      if (!stopped) {
        setStates(found)
      }
    }
    // oxlint-disable-next-line typescript/no-floating-promises -- count() answers for its own failures
    count()
    focusPauseMenu('main')
    return () => {
      stopped = true
    }
  }, [code, linked])

  async function save() {
    await saveNASState(code)
    await reloadStates()
  }

  // The ways out, as a game on this device's; a player who didn't start the game only leaves it
  const ownExits = useExitActions({ exit: onEnd, linked, saveSnapshot: () => saveNASState(code) })
  const exitActions: PauseMenuAction[] = startedHere
    ? ownExits
    : [{ icon: 'icon-[mdi--exit-to-app]', label: t('pauseMenu.leave'), onClick: onLeave, testId: 'pause-leave' }]

  return (
    <div className='game-overlay absolute inset-0'>
      <PauseMenu
        exitActions={exitActions}
        onBack={back}
        onOpen={open}
        onResume={onClose}
        onSave={save}
        page={page}
        snapshots={!linked}
        pages={{
          controls: <JoinedControls pad={pad} />,
          load: <ServerStates code={code} onLoaded={onClose} states={states} />,
          settings: (
            <div className={menuSettingsPage}>
              <MenuSettings
                fullscreen={<PageFullscreen />}
                shader={platform ? <ServerShaderPicker platform={platform} /> : undefined}
              >
                {rotationKey ? <GameRotationChoice gameKey={rotationKey} /> : null}
              </MenuSettings>
            </div>
          ),
          together: (
            <div className='flex flex-col gap-3' data-testid='server-together'>
              {/* Others join from Join a game, where the game is listed. Of a linked pair, the friend's console is
                  listed until they've joined it, and the starter's isn't */}
              {linked ? null : <p className='text-sm text-white/70'>{t('pauseMenu.joinHint')}</p>}
              {/* The starter's console can't tell whether the friend has joined theirs, so the hint stays */}
              {linked && startedHere ? <p className='text-sm text-white/70'>{t('pauseMenu.friendJoinHint')}</p> : null}
              {linked && !startedHere ? (
                <p className='text-sm text-white/70'>{t('pauseMenu.onSecondConsole')}</p>
              ) : null}
              {players && players > 1 ? <p className='text-sm'>{t('pauseMenu.players', { count: players })}</p> : null}
            </div>
          ),
        }}
        players={players}
        saveCount={states?.length}
        title={title}
        where='server'
      />
    </div>
  )
}

/**
 * The pause menu of a guest in a person's game: Resume, Controls, Settings and Leave. Opening it asks the host to pause
 * the game for everyone, which the host may allow (see SharedPauseHost); it opens as well when anyone else pauses, and
 * says who did. Resuming asks the host to run the game again, after the countdown on every screen
 */
export function GuestPauseMenu({
  host,
  onClose,
  onLeave,
  pad,
  pausedBy,
  player,
  rotationKey,
  running,
  title,
}: Readonly<{
  /** The host's name */
  host?: string
  onClose: () => void
  onLeave: () => Promise<void>
  /** The console's controller with the keys that play it, drawn in Controls on a computer */
  pad?: PadKeys
  /** Who paused the game for everyone, when someone has */
  pausedBy?: string
  /** Which player this guest is, when the host has said */
  player?: number | null
  /** What a DS game's turning is kept under on this device: its picture can be turned, for this player alone */
  rotationKey?: string
  /** Whether the game runs on behind the menu, the host not having paused it */
  running?: boolean
  title: string
}>) {
  const { t } = useTranslation()
  const { back, open, page } = useMenuPages(onClose)

  useEffect(() => {
    focusPauseMenu('main')
  }, [])

  const exitActions: PauseMenuAction[] = [
    { icon: 'icon-[mdi--exit-to-app]', label: t('pauseMenu.leave'), onClick: onLeave, testId: 'pause-leave' },
  ]

  return (
    <div className='game-overlay absolute inset-0'>
      <PauseMenu
        exitActions={exitActions}
        host={host}
        onBack={back}
        onOpen={open}
        onResume={onClose}
        onSave={() => Promise.resolve()}
        page={page}
        pages={{
          controls: <JoinedControls pad={pad} />,
          load: null,
          settings: (
            <div className={menuSettingsPage}>
              <MenuSettings fullscreen={<PageFullscreen />} shader={<GuestLookPicker />}>
                {rotationKey ? <GameRotationChoice gameKey={rotationKey} /> : null}
              </MenuSettings>
            </div>
          ),
          together: player ? (
            <p className='text-sm' data-testid='guest-player'>
              {t('playTogether.youArePlayer', { player })}
            </p>
          ) : undefined,
        }}
        pausedBy={pausedBy}
        running={running}
        snapshots={false}
        title={title}
        where='guest'
      />
    </div>
  )
}
