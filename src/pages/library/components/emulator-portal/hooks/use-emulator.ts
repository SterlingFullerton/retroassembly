import { attemptAsync, delay, noop } from 'es-toolkit'
import NoSleep from 'nosleep.js'
import { Nostalgist } from 'nostalgist'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLoaderData } from 'react-router'
import { unstable_serialize, useSWRConfig } from 'swr'
import useSWRImmutable from 'swr/immutable'
import { client } from '#@/api/client.ts'
import { resolveConsole } from '#@/consoles/registry.ts'
import {
  closeAudioContexts,
  failedToOpenGame,
  ignorePageFullscreen,
  installGame,
  installSystemFiles,
  nudge,
  onFailedToOpenGame,
  pauseOutright,
  readGameSave,
  readGameSaveFolder,
  readGamepadsByPlayer,
  readLinkedGameSave,
  readShaderCache,
  replaceAutoState,
  restoreGameSave,
  restoreGameSaveFolder,
  restoreShaderCache,
  setDualShockController,
  skipAutoState,
  startWithoutCamera,
  switchDisc,
  takeState,
  watchContentLoad,
  isStarted,
} from '#@/emulator/adapter.ts'
import { getTunedSettings, getTuneSteps } from '#@/emulator/auto-tune.ts'
import {
  canKeepGames,
  canStoreGames,
  type GameReader,
  getStoredName,
  keepGame,
  markPlayed,
  openGameReader,
  readStoredGame,
} from '#@/emulator/game-storage.ts'
import { keepLastFrame } from '#@/emulator/keep-last-frame.ts'
import { getSoloSaveKind } from '#@/emulator/linked-ds/kinds.ts'
import {
  finishLinkedConsoles,
  getConsoleNickname,
  getHostModuleOptions,
  hostLinkedGuest,
  startLinkedConsoles,
  stopLinkedConsoles,
} from '#@/emulator/linked-ds/linked-consoles.ts'
import { keepLinkedSave, type LinkedSave, loadLinkedSave } from '#@/emulator/linked-ds/own-save.ts'
import {
  getMachineOptions,
  getSnapshotMachine,
  isSameMachine,
  type MachineOptions,
} from '#@/emulator/machine-options.ts'
import { connectOnScreenGamepad, disconnectOnScreenGamepad } from '#@/emulator/on-screen-gamepad.ts'
import { rebindSharing, startSharing } from '#@/emulator/play-together-session.ts'
import { defaultRetroarchConfig } from '#@/emulator/retroarch-defaults.ts'
import { type SaveFiles, unzipSaveFiles } from '#@/emulator/save-folder.ts'
import { saveQueue } from '#@/emulator/save-queue.ts'
import { getSessionPhase } from '#@/emulator/session.ts'
import { keepShaderCache, loadShaderCache } from '#@/emulator/shader-cache.ts'
import { buildInputConfig } from '#@/input/build-input-config.ts'
import {
  useEmulatorLaunched,
  useIsFullscreen,
  useLaunchButton,
  useSpatialNavigationPaused,
} from '#@/pages/library/atoms.ts'
import { setLaunchedShader } from '#@/pages/library/components/emulator-portal/live-shader.ts'
import { announceDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { endTuning, startTuning, usePlayingTuning, useTuneStore } from '#@/pages/library/hooks/use-auto-tune.ts'
import { useGamepads } from '#@/pages/library/hooks/use-gamepads.ts'
import { useLibraryRefresh } from '#@/pages/library/hooks/use-library-refresh.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import type { Rom } from '#@/pages/library/types.ts'
import { bundledSystemFiles } from '#@/pages/library/utils/bundled-cores.ts'
import { DownloadError, type DownloadKind, downloadWithProgress } from '#@/pages/library/utils/download.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { type Download, getLoadingProgress } from '#@/pages/library/utils/loading-progress.ts'
import { getCoreFiles, onCoreDownloadProgress } from '#@/pages/library/utils/nostalgist.ts'
import { focus, offCancel, onCancel } from '#@/pages/library/utils/spatial-navigation.ts'
import type { clientLoader as loader } from '#@/pages/routes/library-platform-rom.tsx'
import { fetchBytes } from '#@/utils/client/fetch-file.ts'
import {
  inFullscreen,
  leaveFullscreen,
  onFullscreenChange,
  toggleFullscreen,
  wantsGameFullscreen,
} from '#@/utils/client/fullscreen.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'
import { createDiscList } from '#@/utils/isomorphic/discs.ts'
import { getGlobalCSSVars } from '#@/utils/isomorphic/misc.ts'
import { usePreference } from '../../../hooks/use-preference.ts'
import { takeDeferredShaders } from '../deferred-shaders.ts'
import type { useEmulatorGamepadMapping } from '../emulator-session-provider.tsx'
import { useLinkedPlan } from './use-linked-plan.ts'

type NostalgistOption = Parameters<typeof Nostalgist.prepare>[0]

// A game and its emulator are downloaded only when the player shows they're about to play: when the pointer reaches the
// Start button, a finger touches it, or it's pressed. Browsing past games downloads none of them, and nor does anything
// else: a controller connecting, or a setting changing, never starts a download
const preparations = new Map<string, Promise<Nostalgist | undefined>>()
// Each game being got ready, by what it's got ready from (see getReadyOnce)
const gettingReady = new Map<string, Promise<Nostalgist | undefined>>()

/** Shuts down an emulator that was got ready and never launched, so its memory is let go */
// The machine each emulator got ready emulates (see machine-options.ts), which its snapshots are kept with
const machines = new WeakMap<Nostalgist, MachineOptions | undefined>()

function discard(emulator: Nostalgist | undefined) {
  if (emulator?.getStatus() !== 'initial') {
    return
  }
  try {
    emulator.exit()
  } catch {}
}

const remapDirectory = '/home/web_user/retroarch/userdata/config/remaps'

// A save that's one byte over and over is what an emulator writes before the game has saved anything
let drawsGames = false
/** Whether the browser can draw a game at all: WebGL can be turned off, or refused on some devices */
function canDrawGames() {
  if (drawsGames) {
    return true
  }
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
  // The test's own drawing surface is given back at once; browsers allow only so many
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  drawsGames = Boolean(context)
  return drawsGames
}

function isBlank(content: Uint8Array) {
  return content.every((byte) => byte === content[0])
}

function isSame(a: Uint8Array, b: Uint8Array | undefined) {
  return a === b || (b !== undefined && a.length === b.length && a.every((byte, index) => byte === b[index]))
}

// A core's system files, downloaded and unpacked once per page
const systemFiles = new Map<string, Promise<SaveFiles>>()

function getSystemFiles(core: string, onProgress?: (loaded: number, total: number | undefined) => void) {
  const bundled = bundledSystemFiles[core]
  if (!bundled) {
    return
  }
  let files = systemFiles.get(core)
  if (!files) {
    files = (async () => {
      try {
        const buffer = await downloadWithProgress(bundled.url, { kind: 'files', onProgress })
        const unpacked = await unzipSaveFiles(new Uint8Array(buffer), '')
        return unpacked.map(([path, content]): SaveFiles[number] => [`${bundled.folder}/${path}`, content])
      } catch (error) {
        // Tried again next time
        systemFiles.delete(core)
        throw error
      }
    })()
    systemFiles.set(core, files)
  }
  return files
}

/** Leaves the fullscreen a launch that failed went into */
async function leaveLaunchFullscreen(entering: Promise<void> | undefined) {
  if (!entering) {
    return
  }
  await entering
  await leaveFullscreen()
}

function hasAnalogStickOnScreen() {
  return globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
}

/** A snapshot to continue from: its file, and the disc it was taken on, for a game on several discs */
export interface ChosenState {
  /** The snapshot itself, for one taken in memory to restart the game where it was (see restartInPlace) */
  content?: Uint8Array
  /** The emulator options kept with it: the machine it's loaded on */
  coreOptions?: null | Record<string, string>
  disc?: null | number
  /** The snapshot's file, for one kept on the server */
  fileId?: string
}

/**
 * Runs one game: prepares it, launches and starts it, saves and exits it. Used once per game, by the session provider
 * around it; components read it with useSession()
 */
// What a linked game's save the page knows came from: the player's own, read for the linked game (see getGameSave)
const linkedSaveFrom = 'linked'

/** A game that started but whose snapshot, to continue from or to restart where it was, couldn't be put back */
class SnapshotNotLoadedError extends Error {
  constructor(cause: unknown) {
    super('The snapshot could not be loaded', { cause })
    this.name = 'SnapshotNotLoadedError'
  }
}

export function useEmulatorSessionController({
  emulatorGamepadMapping,
}: {
  emulatorGamepadMapping: ReturnType<typeof useEmulatorGamepadMapping>
}) {
  const rom: Rom = useRom()
  // The page the game is played from gives its discs, when it's on several: the game's page or the home page
  const { discs = [], gameSave, state } = useLoaderData<typeof loader>() as Partial<Awaited<ReturnType<typeof loader>>>
  // A game on several discs is given the emulator as a disc list and its discs; only the first downloads at start
  const multiDisc = discs.length > 1
  const [currentDisc, setCurrentDisc] = useState(discs[0]?.number ?? 1)
  // Whether the game was launched to continue from the latest save
  const withStateRef = useRef(false)
  // A snapshot other than the newest, picked on the game's page to continue from, for a game on several discs: loaded
  // once the game has started and its disc is in
  const chosenStateRef = useRef<ChosenState | undefined>(undefined)
  // The machine of the snapshot being played from, where this device's emulator options would make another: the game
  // runs on it until one is started that doesn't need it. Loaded on another machine, a snapshot can hang the emulator
  const [forcedMachine, setForcedMachine] = useState<MachineOptions>()
  const forcedMachineRef = useRef<MachineOptions | undefined>(undefined)
  // The game's own save as this page last knew it: put back at launch, or read out while playing. `from` is the server's
  // save it came from, so a newer one from another device is fetched instead. The session is one game's, with one
  // emulator (see EmulatorSessionProvider), so it's never another game's save
  const knownGameSave = useRef<{ content?: Uint8Array; from?: string }>({})
  // A linked game's player's save with their own emulator, which their linked save is kept like as well (see getGameSave)
  const linkedLike = useRef<LinkedSave['like']>(undefined)
  const { preference } = usePreference()
  // The gamepad in use, which may have buttons of its own for this console
  const gamepadId = useGamepads().gamepad?.id
  // The wake lock that keeps the screen on while playing
  const noSleep = useRef<NoSleep | undefined>(undefined)
  // One exit at a time: a double-click on the exit button would otherwise start a second exit while the first runs
  const exitingRef = useRef(false)
  // This session's on-screen gamepad, while the game runs
  const gamepad = useRef<ReturnType<typeof connectOnScreenGamepad> | undefined>(undefined)
  const [exiting, setExiting] = useState(false)
  // Restarting in place with new settings (see restartInPlace)
  const [restarting, setRestarting] = useState(false)
  const [launched, setLaunched] = useEmulatorLaunched()
  const refresh = useLibraryRefresh()
  const [isFullscreen, setIsFullscreen] = useIsFullscreen()
  const [launchButton] = useLaunchButton()
  const [, setSpatialNavigationPaused] = useSpatialNavigationPaused()

  const romUrl = getFileUrl(rom.fileId) || ''

  // Each download this game needs, as far as it's got, for the Start button to show. Updated at most once a frame
  const downloads = useRef(new Map<string, Download>())
  const [, setDownloadsShown] = useState(0)
  const nextFrame = useRef<number | undefined>(undefined)
  const report = useCallback((key: string, progress: Download) => {
    downloads.current.set(key, progress)
    nextFrame.current ??= requestAnimationFrame(() => {
      nextFrame.current = undefined
      setDownloadsShown((count) => count + 1)
    })
  }, [])
  // A file's contents given to the player as a function, which it calls when it needs them: the download happens here,
  // so its progress can be shown. The player takes them as a Uint8Array, not a bare buffer
  const download = useCallback(
    (key: string, kind: DownloadKind, url: string) => async () => {
      const buffer = await downloadWithProgress(url, {
        kind,
        onProgress: (loaded, total) => report(key, { kind, loaded, total }),
      })
      return new Uint8Array(buffer)
    },
    [report],
  )
  // A game's file, kept in the browser's storage where it can be, so it downloads once rather than every time it's
  // played: a disc image is hundreds of megabytes. Reaching for Start only makes sure it's kept (see warmUp); the
  // emulator reads it whole from there when it's got ready. Where it can't be kept, it's downloaded into memory
  const { platform } = rom
  const keepGameFile = useCallback(
    async (fileId: string, fileName: string, shown = true) => {
      if (!canKeepGames()) {
        return
      }
      const name = getStoredName(fileId)
      const [error] = await attemptAsync(() =>
        keepGame(name, getFileUrl(fileId), {
          about: { fileName, platform },
          onProgress: shown ? (loaded, total) => report('game', { kind: 'game', loaded, total }) : undefined,
        }),
      )
      if (error) {
        console.warn("Couldn't keep the game in the browser's storage, so it's loaded into memory", error)
        return
      }
      return name
    },
    [platform, report],
  )
  const downloadGame = useCallback(
    // `shown` false for a disc put in while playing: its button shows it's loading, and the Start button's progress is
    // only for what the start reads
    (fileId: string, fileName: string, shown = true) =>
      async () => {
        const name = await keepGameFile(fileId, fileName, shown)
        if (name) {
          const [, bytes] = await attemptAsync(() => readStoredGame(name, { fileName, platform }))
          if (bytes) {
            return bytes
          }
        }
        if (!shown) {
          return await fetchBytes(getFileUrl(fileId), { what: fileName })
        }
        return await download('game', 'game', getFileUrl(fileId))()
      },
    [download, keepGameFile, platform],
  )
  // A linked game is played with its console's linked emulator, whatever the player's is (see emulator/linked-ds/)
  // Asked for by Play with friends, which then starts the game (see startWithFriends)
  const [withFriends, setWithFriends] = useState(false)
  const linkedPlan = useLinkedPlan(rom.platform, withFriends)
  const { core: chosenCore } = preference.emulator.platform[rom.platform] || {}
  const core = linkedPlan ? linkedPlan.kind.core : chosenCore
  // The emulator's build: a linked game's may be one of its own (see LinkedKind.files)
  const coreFiles = linkedPlan?.kind.files ?? core
  // melonDS DS played alone keeps its save as its linked games do, so the player's save is the same however they play
  const soloSave = linkedPlan ? undefined : getSoloSaveKind(core)
  // How this emulator is started and run, from the console registry
  const {
    launch: launchProfile,
    saveFileType,
    saveFolder,
  } = useMemo(() => resolveConsole(rom.platform, core), [rom.platform, core])

  const platformShader = preference.emulator.platform[rom.platform].shader
  const chosenShader =
    platformShader === 'inherit' ? preference.emulator.shader : (platformShader ?? preference.emulator.shader)

  // Auto-tuning: the settings this game needed on this device to keep full speed, over the player's (see auto-tune.ts).
  // Worked out as the game's page opens, and changed as steps are taken while it plays
  useEffect(() => {
    startTuning(core, rom.id)
    return endTuning
  }, [core, rom.id])
  const tuneStore = useTuneStore()
  const tuning = usePlayingTuning(core, rom.id)
  const chosenCoreOptions = preference.emulator.core[core]
  const tuned = useMemo(
    () =>
      getTunedSettings(
        getTuneSteps(core, chosenCoreOptions, chosenShader || ''),
        tuneStore.enabled ? (tuning?.level ?? 0) : 0,
      ),
    [core, chosenCoreOptions, chosenShader, tuneStore.enabled, tuning?.level],
  )
  const shader = tuned.shaderOff ? '' : chosenShader

  // What the emulator is given depends on the game's files, by name and id, not on the objects the page's data holds
  // them in: the page's data is fetched afresh while a game runs (when an upload ends, say), and a game made anew
  // from the same files would take the place of the one running
  const romFileName = rom?.fileName
  const discGroup = rom?.discGroup
  const discFiles = JSON.stringify(discs.map(({ fileId, fileName }) => [fileId, fileName]))
  const romObject = useMemo(() => {
    if (multiDisc) {
      const files: [fileId: string, fileName: string][] = JSON.parse(discFiles)
      return [
        {
          fileContent: new Blob([createDiscList(files.map(([, fileName]) => fileName))]),
          fileName: `${discGroup}.m3u`,
        },
        // Only the first disc is read at the start, so only its progress is shown. The others are read when they're
        // put in the drive, each kept in storage like the first, so it downloads once. Starting the game counts as
        // playing every disc, so a later disc isn't removed from storage while the first is still being played
        ...files.map(([fileId, fileName], index) => ({
          fileContent:
            index === 0
              ? async () => {
                  for (const [otherId] of files.slice(1)) {
                    markPlayed(getStoredName(otherId))
                  }
                  return await downloadGame(fileId, fileName)()
                }
              : downloadGame(fileId, fileName, false),
          fileName,
        })),
      ]
    }
    // A game read from storage as it plays is put in place at launch; until then the emulator holds a placeholder
    return launchProfile.threads
      ? { fileContent: new Uint8Array(1), fileName: romFileName }
      : { fileContent: downloadGame(rom.fileId, romFileName), fileName: romFileName }
  }, [discFiles, discGroup, downloadGame, launchProfile.threads, multiDisc, rom.fileId, romFileName])
  const { bioses } = preference.emulator.platform[rom.platform]
  const bios = useMemo(
    () =>
      bioses.map(({ fileId, fileName }) => ({
        fileContent: download(`bios:${fileName}`, 'files', getFileUrl(fileId)),
        fileName,
      })),
    [bioses, download],
  )
  const options: NostalgistOption = useMemo(
    () => ({
      bios,
      // A build of its own keeps the emulator's name, which Nostalgist finds the emulator in its script by
      core:
        coreFiles === core
          ? core
          : {
              async js() {
                const { js } = await getCoreFiles(coreFiles)
                return js
              },
              name: core,
              async wasm() {
                const { wasm } = await getCoreFiles(coreFiles)
                return wasm
              },
            },
      retroarchConfig: {
        ...defaultRetroarchConfig,
        // The keyboard, gamepad and on-screen gamepad, as this console's controller
        ...buildInputConfig({
          console: resolveConsole(rom.platform, core),
          gamepad: emulatorGamepadMapping,
          keyboard: preference.input.keyboardMapping,
          ownButtons: gamepadId ? preference.input.consoleButtons?.[rom.platform]?.[gamepadId] : undefined,
          ownKeys: preference.input.consoleKeys?.[rom.platform],
          remapDirectory,
          touch: hasAnalogStickOnScreen(),
        }).retroarchConfig,
        rewind_buffer_size: launchProfile.rewindBufferSize,
        rewind_enable: preference.emulator.platform[rom.platform].rewindEnabled,
        run_ahead_enabled: launchProfile.runAhead,
        video_smooth: preference.emulator.videoSmooth,
        // A larger audio buffer keeps sound from crackling when a frame takes too long
        ...(launchProfile.audioLatency ? { audio_latency: launchProfile.audioLatency } : {}),
        // Each linked console's name to the others, which its wireless address is made from
        // Nor is any console rewound or run fast, the host's or a friend's (theirs are given these settings too): the
        // others would be left behind
        ...(linkedPlan
          ? {
              input_hold_fast_forward: 'nul',
              input_hold_fast_forward_btn: 'nul',
              input_toggle_fast_forward: 'nul',
              netplay_nickname: getConsoleNickname(0),
              rewind_enable: false,
              // Nor run ahead, which runs each frame twice from a snapshot: what a console sent would be sent again
              run_ahead_enabled: false,
            }
          : {}),
      },
      retroarchCoreConfig: {
        ...preference.emulator.core[core],
        ...tuned.coreOptions,
        // Each option that decides the machine is given outright, its default included: one left out keeps the value
        // the last game on this page was given, so a game started after one on another machine would run on that one
        ...getMachineOptions(core, { ...preference.emulator.core[core], ...tuned.coreOptions }),
        ...forcedMachine,
        ...linkedPlan?.kind.coreOptions,
      },
      ...(linkedPlan ? { emscriptenModule: getHostModuleOptions(linkedPlan.kind) } : {}),
      rom: romObject,
      shader,
      // The game's own save is named as this emulator names it, and put in place at launch. Nostalgist's types only list
      // srm and sav, but it takes any extension
      sramType: saveFileType as 'srm',
      // A game on several discs is continued once started, after its disc is put in
      // A linked game always starts afresh: the other consoles have no snapshot to continue from
      state:
        state?.fileId && !multiDisc && !linkedPlan ? download('state', 'files', getFileUrl(state.fileId)) : undefined,
    }),
    [
      romObject,
      bios,
      core,
      coreFiles,
      preference,
      emulatorGamepadMapping,
      gamepadId,
      shader,
      state?.fileId,
      rom.platform,
      launchProfile,
      multiDisc,
      saveFileType,
      download,
      tuned,
      linkedPlan,
      forcedMachine,
    ],
  )

  // What's got ready is known by what it downloads: the game's files, the emulator, its shader and BIOS files, and the
  // snapshot it continues from. The rest of the options, such as the keys and the controller, are read when it's got
  // ready. Nothing is got ready because these change: only reaching for Start or Continue does that (see warmUp)
  const biosFiles = JSON.stringify(bioses.map(({ fileId }) => fileId))
  const preparedState = state?.fileId && !multiDisc && !linkedPlan ? state.fileId : ''
  const linkedCount = linkedPlan?.count ?? 1
  const key = useMemo(
    () => ['emulator', rom.id, coreFiles, shader, discFiles, biosFiles, preparedState, linkedCount],
    [rom.id, coreFiles, shader, discFiles, biosFiles, preparedState, linkedCount],
  )
  const preparedKey = unstable_serialize(key)
  const optionsRef = useRef(options)
  // What the options noted were made for: the page's data changes what's got ready a moment before they're noted
  const optionsKeyRef = useRef(preparedKey)
  useEffect(() => {
    optionsRef.current = options
    optionsKeyRef.current = preparedKey
  })
  // The key this session shows, while it's mounted
  const currentKey = useRef<string | undefined>(preparedKey)
  const { cache, mutate: mutateCache } = useSWRConfig()
  const {
    data,
    error,
    isValidating,
    mutate: prepare,
  } = useSWRImmutable(key, getReadyOnce, { revalidateOnMount: false })

  /**
   * Gets the game ready, joining a time it's already being got ready: the page's data changing can start one just
   * as Start or Continue asks for one, and two would download the game and its snapshot twice and leave an emulator
   * nobody plays
   */
  function getReadyOnce() {
    let getting = gettingReady.get(preparedKey)
    if (!getting) {
      const asked = preparedKey
      getting = (async () => {
        try {
          return await getReady()
        } finally {
          gettingReady.delete(asked)
        }
      })()
      gettingReady.set(asked, getting)
    }
    return getting
  }

  async function getReady() {
    // An emulator with threads can only start on an isolated page (a PSP game's own). Anywhere else nothing is
    // prepared, whatever asks: such a page sends the player to the game's page to play it
    if (launchProfile.threads && !globalThis.crossOriginIsolated) {
      return
    }
    // A game reached for just as the page's data changed, as the button is when a game is saved and left, is got ready
    // once the options for it are noted, and not with the last ones: those continue from the snapshot before the newest
    for (let waited = 0; optionsKeyRef.current !== preparedKey && waited < 2000; waited += 20) {
      await delay(20)
    }
    if (optionsKeyRef.current !== preparedKey) {
      return
    }
    const options = optionsRef.current
    // RetroArch is woken at every refresh of the screen, and the emulator's frames are paced by the clock to 60 a
    // second whatever its refresh rate (see the Nostalgist patch): waiting for every nth refresh only suits rates
    // that are a multiple of 60
    const contentLoad = watchContentLoad()
    const prepared = await Nostalgist.prepare({
      ...options,
      onLog: contentLoad.onLog,
      retroarchConfig: {
        ...options.retroarchConfig,
        // Only what RetroArch and the emulator call errors is logged, which is how a game that can't be opened is heard
        frontend_log_level: 3,
        libretro_log_level: 3,
        log_verbosity: true,
        video_swap_interval: 1,
      },
    })
    contentLoad.attach(prepared)
    machines.set(prepared, getMachineOptions(core, options.retroarchCoreConfig))
    setLaunchedShader(prepared, options.shader || '')
    // Ready only after the player left the game, or its settings changed: let go, rather than kept for as long as the
    // tab is open
    if (currentKey.current !== preparedKey) {
      discard(prepared)
      return
    }
    return prepared
  }

  // The game being played is held from launch to exit, whatever the page's settings or data become meanwhile: were
  // it only read from what was prepared, a change to either would leave Exit, the pause menu and saving without a game
  const [playing, setPlaying] = useState<Nostalgist>()
  const emulator = playing ?? data
  // A game that couldn't start: said where a game that couldn't be got ready is, with Retry
  const [startError, setStartError] = useState<unknown>()
  // A game got ready (by reaching for Start) and then left without being played, or whose settings changed before it
  // was, is let go, rather than held in memory for as long as the tab is open
  useEffect(() => {
    currentKey.current = preparedKey
    return () => {
      currentKey.current = undefined
      const unplayed = (cache.get(preparedKey) as undefined | { data?: Nostalgist })?.data
      if (unplayed?.getStatus() === 'initial') {
        cache.delete(preparedKey)
        discard(unplayed)
      }
    }
  }, [cache, preparedKey])
  // The key the game being played was got ready under, which the page's data changing while it runs can change. Exit
  // lets go of it
  const launchedKey = useRef<string | undefined>(undefined)
  /** Lets go of what was got ready under `key`: the next launch gets a game ready afresh */
  async function forget(key: string) {
    await attemptAsync(() => mutateCache(key, undefined, { revalidate: false }))
  }
  // So its save pictures aren't black (see keepLastFrame)
  useEffect(() => {
    keepLastFrame(launchProfile.canvasThumbnail)
    return () => keepLastFrame(false)
  }, [launchProfile.canvasThumbnail])
  // While a game downloads, Start can still be pressed: it waits for the download
  const isPreparing = !rom
  const isDownloading = isValidating

  // Starts downloading the game, once however often it's asked for
  async function prepareOnce() {
    let preparation = preparations.get(preparedKey)
    if (!preparation) {
      const preparing = preparedKey
      preparation = (async () => {
        try {
          return await prepare()
        } finally {
          preparations.delete(preparing)
        }
      })()
      preparations.set(preparedKey, preparation)
    }
    return await preparation
  }

  // Called when the player looks about to start the game
  // The emulator's download, which happens in the player, is followed here too
  useEffect(
    () =>
      onCoreDownloadProgress((downloaded, loaded, total) => {
        if (downloaded === coreFiles) {
          report('emulator', { kind: 'emulator', loaded, total })
        }
      }),
    [coreFiles, report],
  )

  // The game, for an emulator that reads it as it plays (PPSSPP): kept in the browser's storage where it can be, else
  // downloaded into memory. Fetched once per launch, from the moment the player looks about to start
  const gameFile = useRef<Promise<{ bytes: Uint8Array } | { name: string }> | undefined>(undefined)
  const gameReader = useRef<GameReader | undefined>(undefined)
  function reportGameProgress(loaded: number, total: number | undefined) {
    report('game', { kind: 'game', loaded, total })
  }
  function getGameFile() {
    gameFile.current ??= loadGameFile()
    return gameFile.current
  }
  // A launch that couldn't get the game leaves nothing behind, so the next one tries again
  async function loadGameFile() {
    try {
      return await readGameFile()
    } catch (error) {
      gameFile.current = undefined
      throw error
    }
  }
  async function readGameFile() {
    if (canStoreGames()) {
      const name = getStoredName(rom.fileId)
      try {
        await keepGame(name, romUrl, {
          about: { fileName: rom.fileName, platform: rom.platform },
          onProgress: reportGameProgress,
        })
        return { name }
      } catch (error) {
        console.warn("Couldn't keep the game in the browser's storage, so it's loaded into memory", error)
      }
    }
    return { bytes: await download('game', 'game', romUrl)() }
  }

  // Files the emulator needs besides the game (PPSSPP's fonts), downloaded alongside it
  function getEmulatorFiles() {
    return getSystemFiles(core, (loaded, total) => report('system', { kind: 'files', loaded, total }))
  }

  async function warmUp() {
    // An emulator with threads runs only on an isolated page (a PSP game's own), and is prepared there; on any other page,
    // such as Home's Continue, preparing it ahead would only fail
    if (launchProfile.threads && !globalThis.crossOriginIsolated) {
      return
    }
    if (!data) {
      // A game this device keeps is only made sure of: got ready whole, it would be read into memory, and read again
      // each time the pointer passed Start after the game's snapshots changed, as they do on exit
      const kept = !launchProfile.threads && canKeepGames()
      const [firstDisc] = discs
      await Promise.all([
        attemptAsync(async () => await getEmulatorFiles()),
        kept
          ? attemptAsync(() => keepGameFile(firstDisc?.fileId ?? rom.fileId, firstDisc?.fileName ?? rom.fileName ?? ''))
          : attemptAsync(prepareOnce),
        launchProfile.threads ? attemptAsync(getGameFile) : undefined,
      ])
    }
  }

  // One launch at a time: another press while a game gets ready is let pass
  const launching = useRef(false)

  /**
   * Launches the game: from the start, from the newest snapshot (`withState`), or from a snapshot picked on the game's
   * page (`from`). A launch that fails leaves nothing behind: the next one gets the game ready afresh, out of
   * fullscreen
   */
  async function launch({
    fresh = false,
    from,
    withState,
  }: { fresh?: boolean; from?: ChosenState; withState?: boolean } = {}) {
    if (launching.current) {
      return
    }
    launching.current = true
    setStartError(undefined)
    // Fullscreen now, while the tap on Start or Continue still counts: a browser only allows it just after one, and a
    // game can take longer than that to get ready. Nothing is waited for before this
    let enteringFullscreen: Promise<void> | undefined
    if (wantsGameFullscreen(preference.emulator.fullscreen)) {
      enteringFullscreen = new Promise((resolve) => {
        queueMicrotask(() => resolve(toggleGameFullscreen()))
      })
    }
    const key = preparedKey
    let emulator: Nostalgist | undefined
    try {
      // Nothing is downloaded until now, unless the player reached for the button first
      const emulatorFiles = getEmulatorFiles()
      // Nothing is waited for here unless the machine changes: a wait lets the game be got ready twice
      const machine = machineFor(from, withState)
      if (machine.changed) {
        await takeMachine(machine.forced)
      }
      const anew = machine.changed || fresh
      // A restart in place gets an emulator ready afresh: the one this render holds is the one just shut down
      emulator = anew ? await prepareOnce() : (data ?? (await prepareOnce()))
      if (!emulator || !rom) {
        // Couldn't be got ready: said with the game's buttons, with Retry
        await leaveLaunchFullscreen(enteringFullscreen)
        return
      }
      await setUp(emulator, { emulatorFiles, from, withState })
    } catch (error) {
      gameReader.current?.close()
      gameReader.current = undefined
      // What was put in place for this launch stays with the emulator it was put in, so it's let go: launched again,
      // the game starts from what the next launch asks for, and not what this one did
      await forget(key)
      discard(emulator)
      await leaveLaunchFullscreen(enteringFullscreen)
      throw error
    } finally {
      launching.current = false
    }

    launchedKey.current = key
    setPlaying(emulator)
    setLaunched(true)

    // Only a note that the game was played: failing to make it doesn't fail a game that has started
    await attemptAsync(() => client.launch_records.$post({ form: { core, rom: rom.id } }))
    return emulator
  }

  /**
   * The machine the game is to run on: that of the snapshot it's launched from, where this device's emulator options
   * would make another (`forced`), and this device's own otherwise. `changed` when that isn't what was got ready
   */
  function machineFor(from: ChosenState | undefined, withState: boolean | undefined) {
    // A snapshot taken in memory is of the machine running, and a linked game always starts afresh
    if (from?.content || linkedPlan) {
      return { changed: false, forced: forcedMachineRef.current }
    }
    const snapshot = from ?? (withState ? state : undefined)
    const wanted = getSnapshotMachine(core, snapshot?.coreOptions)
    const own = getMachineOptions(core, { ...preference.emulator.core[core], ...tuned.coreOptions })
    const forced = wanted && !isSameMachine(wanted, own) ? wanted : undefined
    return { changed: !isSameMachine(forced, forcedMachineRef.current), forced }
  }

  /** Has the next emulator got ready for `forced`'s machine, or this device's own, letting go of any got ready for another */
  async function takeMachine(forced: MachineOptions | undefined) {
    forcedMachineRef.current = forced
    const before = optionsRef.current
    setForcedMachine(forced)
    // The emulator is got ready with the options as the page has them, once it has them
    for (let waited = 0; optionsRef.current === before && waited < 2000; waited += 20) {
      await delay(20)
    }
    const pending = preparations.get(preparedKey) ?? gettingReady.get(preparedKey)
    if (pending) {
      const [, stale] = await attemptAsync(() => pending)
      discard(stale ?? undefined)
    }
    discard(data)
    await forget(preparedKey)
  }

  /** Puts in place what the game launches with: the snapshot it continues from, its files and its own save */
  async function setUp(
    emulator: Nostalgist,
    {
      emulatorFiles,
      from,
      withState,
    }: { emulatorFiles: ReturnType<typeof getEmulatorFiles>; from?: ChosenState; withState?: boolean },
  ) {
    // The newest snapshot is put in place before the game boots, and so is any other picked on the game's page. A game
    // on several discs boots without one, and has it loaded once its disc is in
    const chosen = from && (from.content || from.fileId !== state?.fileId) ? from : undefined
    // A snapshot taken in memory to restart where the game was is loaded once it has started, as a game on several
    // discs has its snapshot loaded: the emulator doesn't load one put in place to boot from with its settings changed
    const loadedOnceStarted = chosen && (multiDisc || chosen.content)
    if (!withState || loadedOnceStarted) {
      skipAutoState(emulator)
    }
    chosenStateRef.current = loadedOnceStarted ? chosen : undefined
    if (chosen?.fileId && !loadedOnceStarted) {
      replaceAutoState(emulator, await download('state', 'files', getFileUrl(chosen.fileId))())
    }
    const files = await emulatorFiles
    if (files) {
      installSystemFiles(emulator, files)
    }
    // The game's own save is fetched and read before the game is opened from storage, which only one reader may have
    // open at a time
    const save = await getGameSave()
    let saveFiles: SaveFiles | undefined
    if (save && saveFolder) {
      const folderName = saveFolder.slice(saveFolder.lastIndexOf('/') + 1)
      // A save that can't be read stops the launch, as one that can't be fetched does (see getGameSave)
      try {
        saveFiles = await unzipSaveFiles(save, folderName)
      } catch (error) {
        throw new DownloadError('files', error)
      }
    }
    if (launchProfile.threads) {
      const game = await getGameFile()
      // The next launch fetches it again, or finds it in storage
      gameFile.current = undefined
      if ('name' in game) {
        try {
          gameReader.current = await openGameReader(game.name)
        } catch (error) {
          throw new DownloadError('game', error)
        }
        markPlayed(game.name, { fileName: rom.fileName, platform: rom.platform })
        installGame(emulator, { reader: gameReader.current })
      } else {
        installGame(emulator, game)
      }
    }
    if (saveFiles && saveFolder) {
      restoreGameSaveFolder(emulator, saveFolder, saveFiles)
    } else if (save) {
      restoreGameSave(emulator, save)
    }
    if (launchProfile.shaderCache) {
      restoreShaderCache(emulator, launchProfile.shaderCache, loadShaderCache(rom.fileId))
    }
    withStateRef.current = Boolean(withState) && !chosen
    setCurrentDisc(discs[0]?.number ?? 1)

    if (launchProfile.dualShockRemap && hasAnalogStickOnScreen()) {
      setDualShockController(emulator, remapDirectory)
    }

    const canvas = emulator.getCanvas()
    canvas.setAttribute('tabindex', '-1')
    canvas.dataset.snFocusStyle = JSON.stringify({ display: 'none' })
    focus(canvas)
  }

  /** The game's own save to put back: the latest this page knows, or the server's when it has a newer one */
  async function getGameSave() {
    const known = knownGameSave.current
    // A linked game's save is its linked emulator's: the player's save with it, or their own emulator's made plain
    // when that's newer (see emulator/linked-ds/own-save.ts). So is melonDS DS's played alone
    const sharedSave = linkedPlan?.kind.save ?? soloSave
    if (sharedSave) {
      if (known.from !== linkedSaveFrom) {
        const [error, found] = await attemptAsync(() => loadLinkedSave(rom.id, sharedSave, chosenCore))
        if (!found) {
          throw new DownloadError('files', error)
        }
        linkedLike.current = found.like
        knownGameSave.current = { content: found.content, from: linkedSaveFrom }
      }
      return knownGameSave.current.content
    }
    if (gameSave && gameSave.id !== known.from) {
      // The game has a save, so it isn't started without it: begun empty, its next save would replace the real one as
      // the newest. The launch fails instead, and can be tried again
      const [error, content] = await attemptAsync(() => fetchBytes(getFileUrl(gameSave.fileId), { what: 'the save' }))
      if (!content) {
        throw new DownloadError('files', error)
      }
      knownGameSave.current = { content, from: gameSave.id }
    }
    return knownGameSave.current.content
  }

  /**
   * Reads the game's own save and, when it changed, keeps it through the save queue. The save is read before this
   * returns its promise, so a page being hidden or a game being exited has it already
   */
  /** Keeps the record of the shaders the game has used so far, for the next start (see emulator/shader-cache.ts) */
  function keepShaders() {
    if (emulator && rom && launchProfile.shaderCache) {
      keepShaderCache(rom.fileId, readShaderCache(emulator, launchProfile.shaderCache))
    }
  }

  function keepGameSave() {
    if (!emulator || !rom || !core || !isStarted(emulator.getStatus())) {
      return Promise.resolve()
    }
    if (linkedPlan || soloSave) {
      return keepLinkedGameSave(emulator)
    }
    const content = saveFolder ? readGameSaveFolder(emulator, saveFolder) : readGameSave(emulator)
    if (!content || isBlank(content) || isSame(content, knownGameSave.current.content)) {
      return Promise.resolve()
    }
    knownGameSave.current = { ...knownGameSave.current, content }
    return attemptAsync(() =>
      saveQueue.save({ core, file: new Blob([content]), fileType: saveFileType, rom: rom.id, type: 'game' }),
    ).then(noop)
  }

  /**
   * Keeps a linked game's save, as its console's linked emulator's (see emulator/linked-ds/own-save.ts), and melonDS DS's
   * played alone the same way
   */
  function keepLinkedGameSave(running: Nostalgist) {
    const content = linkedPlan ? readLinkedGameSave(running) : readGameSave(running)
    if (!content || isBlank(content) || isSame(content, knownGameSave.current.content)) {
      return Promise.resolve()
    }
    knownGameSave.current = { ...knownGameSave.current, content }
    const kind = linkedPlan?.kind.save ?? soloSave
    if (!kind) {
      return Promise.resolve()
    }
    return attemptAsync(() => keepLinkedSave(rom.id, content, { kind, like: linkedLike.current })).then(noop)
  }

  const { t } = useTranslation()
  const notify = useNotice()
  // Said under the game's buttons, as the reason it couldn't start
  const unopenedGame = "The emulator couldn't open this game's file"

  /**
   * Starts the launched game. One that can't start (a BIOS it won't take, a broken file, no memory left) is put away
   * as an exit would, and the failure said with the game's buttons, rather than left as a black screen with no way out
   */
  async function start(launchedEmulator = emulator) {
    if (!launchedEmulator || !rom) {
      return
    }
    try {
      // Without it the game would run unseen, on a black screen
      if (!canDrawGames()) {
        throw new Error('This browser has WebGL turned off or unavailable')
      }
      // RetroArch runs on with its own menu when it can't open the game's file: that's a game that couldn't start
      // Said while it starts, it's dealt with once the start is over, just below; said after, it's dealt with then
      let started = false
      onFailedToOpenGame(launchedEmulator, () => {
        if (started && isStarted(launchedEmulator.getStatus())) {
          // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
          abandon(launchedEmulator, new Error(unopenedGame))
        }
      })
      await startGame(launchedEmulator)
      started = true
      if (failedToOpenGame(launchedEmulator)) {
        await abandon(launchedEmulator, new Error(unopenedGame))
      }
    } catch (error) {
      if (failedToOpenGame(launchedEmulator)) {
        await abandon(launchedEmulator, new Error(unopenedGame))
        return
      }
      // Running all the same: only something after the start failed, such as loading the save to continue from
      if (isStarted(launchedEmulator.getStatus())) {
        if (error instanceof SnapshotNotLoadedError) {
          notify(t('error.loadSnapshotFailed'))
        }
        return
      }
      await abandon(launchedEmulator, error)
    }
  }

  /**
   * Restarts the game where it is with settings just changed, such as its emulator's options from the pause menu,
   * which an emulator only reads as it starts: the game's state is taken in memory, its save and shaders kept, the
   * emulator shut down and got ready afresh with `applySettings` applied, and the game started from that state. The
   * game's screen stays up throughout, and fullscreen with it
   */
  async function restartInPlace(applySettings?: () => Promise<void>, snapshot?: ChosenState) {
    const running = emulator
    if (!running || !isStarted(running.getStatus()) || exitingRef.current) {
      return
    }
    exitingRef.current = true
    setRestarting(true)
    try {
      const taken = await takeState(running)
      const disc = currentDisc
      const machine = machines.get(running)
      // Back where it was, or from a snapshot of another machine picked in the pause menu (see loadSnapshot)
      const from: ChosenState = snapshot ?? { content: new Uint8Array(await taken.state.arrayBuffer()), disc }
      keepShaders()
      await keepGameSave()
      try {
        running.exit()
      } finally {
        running.getCanvas().remove()
        setPlaying(undefined)
      }
      disconnectOnScreenGamepad(gamepad.current)
      gamepad.current = undefined
      gameReader.current?.close()
      gameReader.current = undefined
      await attemptAsync(closeAudioContexts)
      if (launchedKey.current) {
        await forget(launchedKey.current)
        launchedKey.current = undefined
      }
      if (applySettings) {
        const before = optionsRef.current
        await applySettings()
        // The next emulator is got ready with the settings as the page has them, once it has them
        for (let waited = 0; optionsRef.current === before && waited < 2000; waited += 50) {
          await delay(50)
        }
      }
      // Settings that change the machine emulated start the game from its beginning: where it was is a snapshot of the
      // machine before, which the new one can't take up, so it's kept as a snapshot instead
      const machineChanged =
        !snapshot && !isSameMachine(getMachineOptions(core, optionsRef.current.retroarchCoreConfig), machine)
      let restarted: Nostalgist | undefined
      let failure: unknown
      try {
        restarted = await launch({
          fresh: true,
          from: machineChanged ? undefined : from,
          // The newest snapshot is the one put in place as the game boots
          withState: Boolean(snapshot?.fileId) && snapshot?.fileId === state?.fileId,
        })
      } catch (error) {
        failure = error
      }
      if (machineChanged && restarted) {
        await attemptAsync(() =>
          saveQueue.save({ core, coreOptions: machine, disc, rom: rom.id, type: 'auto', ...taken }),
        )
        notify(t('emulator.machineChanged'), { tone: 'info' })
      }
      if (!restarted) {
        // Couldn't be got ready again (a download failed, or there's no memory for it). Where the game was is kept as
        // a snapshot, and the page is put back as after a game that couldn't start, with Retry: not left black, with
        // no game for the menu or Exit to act on
        await attemptAsync(() =>
          saveQueue.save({ core, coreOptions: machine, disc, rom: rom.id, type: 'auto', ...taken }),
        )
        await abandon(undefined, failure)
        await attemptAsync(refresh)
        return
      }
      await start(restarted)
      // Anyone playing along is carried over to the restarted game, over the same connection
      await attemptAsync(() => rebindSharing(restarted))
    } finally {
      exitingRef.current = false
      setRestarting(false)
    }
  }

  /**
   * Loads one of the game's snapshots into the running game. One made on another machine than the one running (see
   * machine-options.ts) has the game restarted on its machine first: loaded as it is, it could hang the emulator
   */
  async function loadSnapshot(snapshot: {
    coreOptions?: null | Record<string, string>
    disc?: null | number
    fileId: string
  }) {
    const running = emulator
    if (!running) {
      return
    }
    const wanted = getSnapshotMachine(core, snapshot.coreOptions)
    if (wanted && !linkedPlan && !isSameMachine(wanted, machines.get(running))) {
      await restartInPlace(undefined, {
        coreOptions: snapshot.coreOptions,
        disc: snapshot.disc,
        fileId: snapshot.fileId,
      })
      return
    }
    // A save of a game on several discs is loaded with its disc in the drive
    if (snapshot.disc && multiDisc) {
      await switchToDisc(snapshot.disc)
    }
    await running.loadState(getFileUrl(snapshot.fileId))
  }

  /** Puts away a game that was launched but couldn't start, as exit does one that ran */
  async function abandon(failed: Nostalgist | undefined, error: unknown) {
    stopLinkedConsoles()
    try {
      failed?.exit()
    } catch {}
    failed?.getCanvas().remove()
    setLaunched(false)
    setPlaying(undefined)
    disconnectOnScreenGamepad(gamepad.current)
    gamepad.current = undefined
    gameReader.current?.close()
    gameReader.current = undefined
    await attemptAsync(closeAudioContexts)
    noSleep.current?.disable()
    await leaveFullscreen()
    setSpatialNavigationPaused(false)
    setIsFullscreen(false)
    focus(launchButton)
    offCancel()
    // The game is let go: Retry gets it ready afresh
    if (launchedKey.current) {
      await forget(launchedKey.current)
      launchedKey.current = undefined
    }
    setStartError(error ?? new Error('The game could not start'))
  }

  async function startGame(emulator: Nostalgist) {
    ignorePageFullscreen(emulator)
    await startWithoutCamera(emulator)
    pauseOutright(emulator)
    // The on-screen controls that need more than key presses: the N64's analog stick, the ColecoVision's joystick and
    // keypad, the arcade, Atari and Channel F sticks, the Atari 5200's keypad, the PlayStation's two analog sticks,
    // the Virtual Boy's right d-pad, the Disk System's flip disk button and the Odyssey²'s joystick
    if (launchProfile.attachVirtualGamepad) {
      gamepad.current = connectOnScreenGamepad(emulator)
    }
    // The controller chosen as player 1 (Settings › Controls) plays as player 1, wherever the browser lists it
    readGamepadsByPlayer(emulator)
    const canvas = emulator.getCanvas()
    if (canvas) {
      canvas.style.opacity = '1'
      const cssVars = getGlobalCSSVars(preference)
      if (cssVars['--game-saturate'] !== '100%') {
        canvas.style.filter = `saturate(var(--game-saturate))`
      }
      focus('canvas')
    }

    // Asked for when Start was pressed (see launch); asked again in case that was refused
    if (wantsGameFullscreen(preference.emulator.fullscreen)) {
      await toggleGameFullscreen()
    }
    onCancel(noop)
    noSleep.current ||= new NoSleep()
    // A browser may refuse to keep the screen on; the game goes on regardless
    await attemptAsync(() => noSleep.current?.enable() ?? Promise.resolve())

    // ad-hoc patch for mupen64plus_next
    if (launchProfile.nudgeAfterStart) {
      await nudge(emulator)
    }

    if (linkedPlan) {
      await startLinked(emulator, linkedPlan)
      return
    }

    // A game on several discs is continued once started, after its disc is put in
    const chosen = chosenStateRef.current
    chosenStateRef.current = undefined
    const continueFrom: ChosenState | undefined = chosen ?? (multiDisc && withStateRef.current ? state : undefined)
    if (continueFrom?.content || continueFrom?.fileId) {
      // The game is running by now: one whose snapshot can't be put back is said, rather than left looking like a
      // game that started afresh for no reason
      try {
        if (multiDisc) {
          await switchToDisc(continueFrom.disc ?? discs[0].number, discs[0].number, emulator)
        }
        // A state held in memory comes from restarting where the game was (see restartInPlace)
        await emulator.loadState(
          continueFrom.content
            ? new Blob([new Uint8Array(continueFrom.content)])
            : getFileUrl(continueFrom.fileId ?? ''),
        )
      } catch (error) {
        throw new SnapshotNotLoadedError(error)
      }
    }
  }

  /**
   * Starts the other consoles of a linked game, each in its frame with the same emulator, game and BIOS files as the
   * host's, now that the host's has started
   */
  async function startLinked(host: Nostalgist, { count, friends, kind, origins }: NonNullable<typeof linkedPlan>) {
    const [coreFiles, game, ...biosFiles] = await Promise.all([
      getCoreFiles(kind.files ?? kind.core),
      downloadGame(rom.fileId, romFileName)(),
      ...bioses.map(({ fileId, fileName }) => download(`bios:${fileName}`, 'files', getFileUrl(fileId))()),
    ])
    // Exited while those were fetched: there's no game to link
    const status = host.getStatus()
    if (!isStarted(status)) {
      return
    }
    startLinkedConsoles({
      count,
      game: {
        bios: bioses.map(({ fileName }, index) => ({ content: new Blob([biosFiles[index]]), fileName })),
        core: coreFiles,
        rom: { content: new Blob([game]), fileName: romFileName },
      },
      host,
      kind,
      origins,
      // The host's controller settings, which a friend's controller is read with on their console
      retroarchConfig: { ...optionsRef.current.retroarchConfig, rewind_enable: false },
      upfront: !friends,
    })
    // Listed in Join a game: each friend who joins gets the next console, with the picture, sound and controls of their
    // own (see hostLinkedGuest)
    // Not waited for: it's done once the first friend has answered, which the game's start doesn't hang on
    if (friends) {
      // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures (see fail)
      startSharing({
        controls: resolveConsole(rom.platform, core).controls,
        core,
        emulator: host,
        hostGuest: hostLinkedGuest,
        places: count - 1,
        platform: rom.platform,
        rom: rom.id,
        // Everyone stays on their console
        seatHost: () => false,
        title: getRomGoodcodes(rom).rom,
      })
    }
  }

  const launchWithFriends = useRef<{ reject: (error: unknown) => void; resolve: (emulator?: Nostalgist) => void }>(
    undefined,
  )
  /**
   * Starts the game linked, for friends to join through Play together: Play with friends. Done as launch() is, once the
   * linked game's settings are in place
   */
  function startWithFriends() {
    if (launching.current || launched) {
      return Promise.resolve(undefined)
    }
    setWithFriends(true)
    return new Promise<Nostalgist | undefined>((resolve, reject) => {
      launchWithFriends.current = { reject, resolve }
    })
  }
  async function launchLinked(waiting: { reject: (error: unknown) => void; resolve: (emulator?: Nostalgist) => void }) {
    try {
      waiting.resolve(await launch())
    } catch (error) {
      // The next Start is the usual one
      setWithFriends(false)
      waiting.reject(error)
    }
  }
  useEffect(() => {
    const waiting = launchWithFriends.current
    if (waiting && linkedPlan?.friends) {
      launchWithFriends.current = undefined
      // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
      launchLinked(waiting)
    }
  })

  /** Puts disc `number` of a game on several discs in the drive */
  /**
   * Puts disc `number` in. In the game being played, or in `target`: a game restarted where it was is another emulator
   * than the one this render holds, which has been shut down
   */
  async function switchToDisc(number: number, from = currentDisc, target = emulator) {
    const to = discs.findIndex((disc) => disc.number === number)
    const current = discs.findIndex((disc) => disc.number === from)
    if (!target || to === -1 || current === -1 || to === current) {
      return
    }
    await switchDisc(target, current + 1, to + 1)
    setCurrentDisc(number)
  }

  async function exit({ reloadAfterExit = false } = {}) {
    const status = emulator?.getStatus() || ''
    if (exitingRef.current || !isStarted(status)) {
      return
    }
    exitingRef.current = true
    setExiting(true)
    // Each friend's console sends them its last save before it's shut down
    await finishLinkedConsoles()
    setWithFriends(false)
    // Read before the emulator shuts down; uploaded while the rest of the exit goes on
    keepShaders()
    const keeping = keepGameSave()
    try {
      try {
        emulator?.exit()
      } finally {
        // The canvas covers the whole page and hides the cursor, so it has to go even if shutting down failed
        emulator?.getCanvas().remove()
        setLaunched(false)
        setPlaying(undefined)
      }
      // Shaders picked in the pause menu, kept on this device already, now in the page's settings too, for the next game
      if (Object.keys(takeDeferredShaders()).length > 0) {
        announceDeviceSettings()
      }
      // Otherwise the browser would keep the shut-down emulator, and the game in its memory, for as long as the page is open
      disconnectOnScreenGamepad(gamepad.current)
      gamepad.current = undefined
      gameReader.current?.close()
      gameReader.current = undefined
      await attemptAsync(closeAudioContexts)
      noSleep.current?.disable()
      await leaveFullscreen()
      setSpatialNavigationPaused(false)
      setIsFullscreen(false)
      focus(launchButton)
      offCancel()
      // The game is let go, to be downloaded again when it's next started: what it was got ready under, which the
      // page's data or settings changing while it ran may have made other than what the page shows now
      if (launchedKey.current) {
        await forget(launchedKey.current)
        launchedKey.current = undefined
      }
      if (reloadAfterExit) {
        await keeping
        await refresh()
      }
    } finally {
      exitingRef.current = false
      setExiting(false)
    }
  }

  /** Gets the game ready again, after it couldn't be: what Retry asks for */
  async function prepareAgain() {
    setStartError(undefined)
    return await prepare()
  }

  // oxlint-disable-next-line react/invariant -- internal Oxc React Compiler crash (PruneHoistedContexts) on this declaration, not a fault of the code; the hook runs unoptimized either way; report upstream: https://github.com/oxc-project/oxc/issues/new/choose
  async function toggleGameFullscreen() {
    await toggleFullscreen()
    setIsFullscreen(inFullscreen())
    if (emulator) {
      focus(emulator.getCanvas())
    }
  }

  useEffect(() => onFullscreenChange(() => setIsFullscreen(inFullscreen())), [setIsFullscreen])

  return {
    core,
    currentDisc: multiDisc ? currentDisc : undefined,
    discs: multiDisc ? discs : [],
    emulator,
    error: error ?? startError,
    exit,
    isDownloading,
    isFullscreen,
    isPreparing,
    keepGameSave,
    launch,
    launched,
    launchProfile,
    loadingProgress: getLoadingProgress(downloads.current.values()),
    loadSnapshot,
    // The machine the running game is emulated on, which its snapshots are kept with
    machineOptions: emulator ? machines.get(emulator) : undefined,
    phase: getSessionPhase({ exiting, launched, preparing: isDownloading }),
    prepare: prepareAgain,
    restarting,
    restartInPlace,
    setLaunched,
    start,
    startWithFriends,
    switchToDisc,
    toggleFullscreen: toggleGameFullscreen,
    warmUp,
  }
}
