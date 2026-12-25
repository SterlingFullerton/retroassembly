import { attemptAsync } from 'es-toolkit'
import NoSleep from 'nosleep.js'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLoaderData } from 'react-router'
import { client } from '#@/api/client.ts'
import { getVolume } from '#@/emulator/audio.ts'
import { type DolphinEvents, DolphinPlayer } from '#@/emulator/dolphin/dolphin-embed.js'
import { DolphinGame, DolphinStartError, DolphinUnsupportedError } from '#@/emulator/dolphin/game.ts'
import { createDolphinFrame, getDolphinStartOptions, showDolphinFrame } from '#@/emulator/dolphin/launch.ts'
import { packDolphinSaves, unpackDolphinSaves } from '#@/emulator/dolphin/saves.ts'
import { getWiiExtension, rememberWiiGameId } from '#@/emulator/dolphin/wii-extension.ts'
import { saveQueue } from '#@/emulator/save-queue.ts'
import { useEmulatorLaunched, useIsFullscreen, useLaunchButton } from '#@/pages/library/atoms.ts'
import { useLibraryRefresh } from '#@/pages/library/hooks/use-library-refresh.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { type DownloadKind, downloadWithProgress } from '#@/pages/library/utils/download.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { type Download, getLoadingProgress } from '#@/pages/library/utils/loading-progress.ts'
import { focus, offCancel } from '#@/pages/library/utils/spatial-navigation.ts'
import type { clientLoader as loader } from '#@/pages/routes/library-platform-rom.tsx'
import { inFullscreen, leaveFullscreen, toggleFullscreen, wantsGameFullscreen } from '#@/utils/client/fullscreen.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'
import type { ChosenState } from '../hooks/use-emulator.ts'
import type { LaunchSession } from '../launch-session.ts'

/** The emulator's name, which its snapshots and saves are kept under */
export const dolphinCore = 'dolphin'

/** A picture for a snapshot taken when the game gave none: a blank one, the 4:3 of the game's screen */
async function blankPicture() {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 3
  const context = canvas.getContext('2d')
  if (context) {
    context.fillStyle = 'black'
    context.fillRect(0, 0, 4, 3)
  }
  return await new Promise<Blob>((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? new Blob([], { type: 'image/png' })), 'image/png')
  })
}

function isSame(a: Uint8Array, b: Uint8Array | undefined) {
  return b !== undefined && a.length === b.length && a.every((byte, index) => byte === b[index])
}

/** Leaves the fullscreen a launch that failed went into */
async function leaveLaunchFullscreen(entering: Promise<void> | undefined) {
  if (entering) {
    await entering
    await leaveFullscreen()
  }
}

/**
 * Runs one GameCube or Wii game in the Dolphin web player, in a frame of its own: starts it, from a snapshot or its own
 * save, takes and loads snapshots, keeps its own save, and exits it. Nothing of RetroArch's is used: the player has
 * no shaders, rewind, emulator options or playing together. Used once per game, by the session around it
 */
export function useDolphinSessionController() {
  const rom = useRom()
  const { gameSave, state } = useLoaderData<typeof loader>() as Partial<Awaited<ReturnType<typeof loader>>>
  const { preference } = usePreference()
  const { t } = useTranslation()
  const notify = useNotice()
  const refresh = useLibraryRefresh()
  const [launched, setLaunched] = useEmulatorLaunched()
  const [launchButton] = useLaunchButton()
  const [, setIsFullscreen] = useIsFullscreen()
  const [game, setGame] = useState<DolphinGame>()
  // The player's frame, while its game runs
  const [frame, setFrame] = useState<HTMLIFrameElement>()
  // Off: the game runs as fast as the computer can
  const [speedLimited, setSpeedLimited] = useState(true)
  const [error, setError] = useState<unknown>()
  const [preparing, setPreparing] = useState(false)
  const [exiting, setExiting] = useState(false)
  const [stats, setStats] = useState<{ fps: number; speed: number; vps: number }>()
  // The game's own save as this page last knew it, and the server's save it came from (see getGameSave)
  const knownGameSave = useRef<{ content?: Uint8Array; from?: string }>({})
  const launching = useRef(false)
  // The start being given up, from the notice that it's taking long: it ends quietly, with nothing said under Start
  const giving = useRef<DolphinGame | undefined>(undefined)
  const givenUp = useRef(false)
  // Automatic snapshots held back: the game was to continue from a snapshot that didn't load, and started from the
  // beginning instead, which a snapshot taken now would put in the good one's place as the newest. Until the player
  // takes or loads one themselves
  const [snapshotsHeld, setSnapshotsHeld] = useState(false)
  // Told of the keys and buttons the frame sends the page (see DolphinPortal)
  const hostInput = useRef<((input: DolphinEvents['input']) => void) | undefined>(undefined)
  const exitingRef = useRef(false)
  const noSleep = useRef<NoSleep | undefined>(undefined)

  // Each download, as far as it's got, for the Start button to show. Updated at most once a frame
  const downloads = useRef(new Map<string, Download>())
  const [loadingProgress, setLoadingProgress] = useState(() => getLoadingProgress([]))
  const nextFrame = useRef<number | undefined>(undefined)
  const report = useCallback((key: string, progress: Download) => {
    downloads.current.set(key, progress)
    nextFrame.current ??= requestAnimationFrame(() => {
      nextFrame.current = undefined
      setLoadingProgress(getLoadingProgress(downloads.current.values()))
    })
  }, [])

  async function download(key: string, kind: DownloadKind, url: string) {
    const buffer = await downloadWithProgress(url, {
      kind,
      onProgress: (loaded, total) => report(key, { kind, loaded, total }),
    })
    return new Uint8Array(buffer)
  }

  /**
   * The game's own save to start with: the latest this page knows, or the server's when it has a newer one. A game
   * that has one isn't started without it: begun empty, its next save would replace the real one as the newest
   */
  async function getGameSave() {
    const known = knownGameSave.current
    if (gameSave && gameSave.id !== known.from) {
      const content = await download('save', 'files', getFileUrl(gameSave.fileId))
      knownGameSave.current = { content, from: gameSave.id }
    }
    return knownGameSave.current.content
  }

  /** The snapshot to continue from: one picked, one held in memory, or with Continue the newest */
  async function getStartState(from: ChosenState | undefined, withState: boolean | undefined) {
    if (from?.content) {
      return from.content
    }
    const chosen = from ?? (withState ? state : undefined)
    if (chosen?.fileId) {
      return await download('state', 'files', getFileUrl(chosen.fileId))
    }
  }

  function settle(started: DolphinGame | undefined) {
    noSleep.current?.disable()
    setGame(undefined)
    setFrame(undefined)
    setSpeedLimited(true)
    setLaunched(false)
    setStats(undefined)
    setIsFullscreen(false)
    focus(launchButton)
    offCancel()
    if (started) {
      // oxlint-disable-next-line typescript/no-floating-promises -- exit answers for its own failures
      started.exit()
    }
  }

  // A game that stopped by itself, once running: put away, and said with the game's buttons, with Retry
  async function crash(started: DolphinGame, crashed: DolphinStartError) {
    console.error('The Dolphin player stopped:', crashed.message, crashed.log)
    settle(started)
    setSnapshotsHeld(false)
    await leaveFullscreen()
    setError(crashed)
    notify(t('error.dolphinStopped'))
  }

  /** Gives up a start that's taking long, as the notice that says so offers */
  async function giveUp() {
    const starting = giving.current
    if (starting) {
      givenUp.current = true
      await starting.exit()
    }
  }

  /** Starts the game: from the start, from the newest snapshot (`withState`), or from one picked (`from`) */
  async function launch({ from, withState }: { fresh?: boolean; from?: ChosenState; withState?: boolean } = {}) {
    if (launching.current || game) {
      return
    }
    launching.current = true
    givenUp.current = false
    setError(undefined)
    downloads.current.clear()
    setLoadingProgress(getLoadingProgress([]))
    // Fullscreen now, while the press of Start still counts: the player takes longer than that to start
    let enteringFullscreen: Promise<void> | undefined
    if (wantsGameFullscreen(preference.emulator.fullscreen)) {
      enteringFullscreen = new Promise((resolve) => {
        queueMicrotask(() => resolve(toggleFullscreen()))
      })
    }
    let frame: HTMLIFrameElement | undefined
    let started: DolphinGame | undefined
    try {
      // The player runs on threads, which only a cross-origin isolated page allows (a GameCube or Wii game's own)
      if (!globalThis.crossOriginIsolated) {
        throw new DolphinUnsupportedError(['cross-origin isolation'])
      }
      setPreparing(true)
      const [save, startState] = await Promise.all([getGameSave(), getStartState(from, withState)])
      const saves = save ? await unpackDolphinSaves(save) : undefined
      const shown = createDolphinFrame(document)
      frame = shown
      const running = new DolphinGame(new DolphinPlayer(shown), () => shown.remove(), {
        onCrash: (crashed) => crash(running, crashed),
        onInput: (input) => hostInput.current?.(input),
        // The player's own files, then the game's the first time it's played on this browser
        onProgress: (what, loaded, total) =>
          what === 'player'
            ? report('emulator', { kind: 'emulator', loaded, total })
            : report('game', { kind: 'game', loaded, total }),
        onStalled(seconds, log) {
          console.warn(`The game shows nothing after ${seconds} s`, log)
          notify(t('dolphin.stalled'), { action: { label: t('common.exit'), run: giveUp }, tone: 'info' })
        },
        onStateLoaded(ok) {
          if (!ok && startState) {
            setSnapshotsHeld(true)
            notify(t('dolphin.stateNotLoaded'))
          }
        },
        onStats: setStats,
        onStorageFreed: () => notify(t('dolphin.storageFreed'), { tone: 'info' }),
      })
      started = running
      giving.current = running
      const gameId = await running.start(
        getDolphinStartOptions({
          fileId: rom.fileId,
          fileName: rom.fileName,
          gameUrl: new URL(getFileUrl(rom.fileId), location.href).href,
          saves,
          state: startState,
          volume: getVolume(),
          wiimoteExtension: rom.platform === 'wii' ? getWiiExtension(rom.id, getRomGoodcodes(rom).rom) : undefined,
        }),
      )
      // Known for the next start, by which the Wii Remote may get another default
      if (rom.platform === 'wii' && gameId) {
        rememberWiiGameId(rom.id, gameId)
      }
    } catch (launchError) {
      if (launchError instanceof DolphinStartError) {
        console.error('The Dolphin player could not start the game:', launchError.message, launchError.log)
      }
      if (started) {
        await started.exit()
      } else {
        frame?.remove()
      }
      await leaveLaunchFullscreen(enteringFullscreen)
      // Given up from the notice: nothing failed
      if (givenUp.current) {
        return
      }
      throw launchError
    } finally {
      launching.current = false
      giving.current = undefined
      setPreparing(false)
    }

    if (!frame || !started) {
      return
    }
    showDolphinFrame(frame)
    setFrame(frame)
    setGame(started)
    setLaunched(true)
    setIsFullscreen(inFullscreen())
    noSleep.current ||= new NoSleep()
    await attemptAsync(() => noSleep.current?.enable() ?? Promise.resolve())
    // Only a note that the game was played: failing to make it doesn't fail a game that has started
    await attemptAsync(() => client.launch_records.$post({ form: { core: dolphinCore, rom: rom.id } }))
    return started
  }

  /**
   * Reads the game's own save and, when it changed, keeps it through the save queue. Never throws: a save that doesn't
   * upload stays queued
   */
  async function keepGameSave() {
    if (!game?.isStarted()) {
      return
    }
    const [, files] = await attemptAsync(() => game.getSaves())
    const content = files ? packDolphinSaves(files) : undefined
    if (!content || isSame(content, knownGameSave.current.content)) {
      return
    }
    knownGameSave.current = { ...knownGameSave.current, content }
    await attemptAsync(() =>
      saveQueue.save({ core: dolphinCore, file: new Blob([content]), fileType: 'zip', rom: rom.id, type: 'game' }),
    )
  }

  /**
   * Takes a snapshot of the game, with a picture of it, which the player takes paused too. An automatic one isn't taken
   * while they're held back (see snapshotsHeld); one the player takes lets them go on again
   */
  async function saveSnapshot(type: 'auto' | 'manual') {
    if (!game?.isStarted()) {
      throw new Error('No game is running')
    }
    if (type === 'auto' && snapshotsHeld) {
      return
    }
    const snapshot = await game.saveState()
    const thumbnail = (await game.screenshot()) ?? (await blankPicture())
    await saveQueue.save({ core: dolphinCore, rom: rom.id, state: new Blob([snapshot]), thumbnail, type })
    if (type === 'manual') {
      setSnapshotsHeld(false)
    }
  }

  /** Puts the game back to a snapshot kept on the server */
  async function loadSnapshot(snapshot: { fileId: string }) {
    if (!game?.isStarted()) {
      return
    }
    const content = await download('load', 'files', getFileUrl(snapshot.fileId))
    // Rejected when Dolphin couldn't load it, which the menu says
    await game.loadState(content)
    setSnapshotsHeld(false)
  }

  /** Has `listener` told of each key and button the frame sends the page; returns how to stop */
  function onHostInput(listener: (input: DolphinEvents['input']) => void) {
    hostInput.current = listener
    return () => {
      if (hostInput.current === listener) {
        hostInput.current = undefined
      }
    }
  }

  async function setSpeedLimit(on: boolean) {
    setSpeedLimited(on)
    await attemptAsync(async () => await game?.setSpeedLimit(on))
  }

  async function exit({ reloadAfterExit = false } = {}) {
    if (!game || exitingRef.current) {
      return
    }
    exitingRef.current = true
    setExiting(true)
    try {
      await keepGameSave()
      settle(undefined)
      setSnapshotsHeld(false)
      await game.exit()
      await leaveFullscreen()
      if (reloadAfterExit) {
        await refresh()
      }
    } finally {
      exitingRef.current = false
      setExiting(false)
    }
  }

  /** What Retry asks for: the next Start begins afresh */
  async function prepare() {
    setError(undefined)
    await Promise.resolve()
  }

  const launchSession: LaunchSession = {
    error,
    frame: true,
    isDownloading: preparing,
    isPreparing: !rom,
    launch,
    loadingProgress,
    prepare,
    // Played alone: the player has no playing together
    startWithFriends: () => Promise.resolve(),
    // Nothing is fetched ahead: the player fetches the game itself, into its own storage, once it starts
    warmUp: () => Promise.resolve(),
  }

  return {
    exit,
    exiting,
    frame,
    game,
    keepGameSave,
    launched,
    launchSession,
    loadSnapshot,
    onHostInput,
    saveSnapshot,
    setSpeedLimit,
    snapshotsHeld,
    speedLimit: speedLimited,
    stats,
  }
}
