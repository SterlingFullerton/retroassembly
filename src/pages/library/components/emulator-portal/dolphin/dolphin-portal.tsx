import { attemptAsync } from 'es-toolkit'
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigation } from 'react-router'
import { followVolume, getVolume } from '#@/emulator/audio.ts'
import type { DolphinHostButton } from '#@/emulator/dolphin/dolphin-embed.js'
import { getDolphinHostInput, getPauseButtons } from '#@/emulator/dolphin/host-input.ts'
import { getDolphinVolume } from '#@/emulator/dolphin/launch.ts'
import { RadixThemePortal } from '#@/pages/components/radix-theme-portal.tsx'
import { useShowGameOverlayContent } from '#@/pages/library/atoms.ts'
import { holdBack } from '#@/pages/library/hooks/use-cross-origin-isolated-navigation.ts'
import { useGamepadMapping } from '#@/pages/library/hooks/use-gamepad-mapping.ts'
import { useKeyboardMapping } from '#@/pages/library/hooks/use-keyboard-mapping.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { usePlayTime } from '#@/pages/library/hooks/use-play-time.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { getKeyCodeFromName, getKeyNameFromCode } from '#@/pages/library/utils/keyboard.ts'
import { cancel } from '#@/pages/library/utils/spatial-navigation.ts'
import { Gamepad } from '#@/utils/client/gamepad.ts'
import { useBlackBarsWhilePlaying } from '../hooks/use-black-bars-while-playing.ts'
import { DolphinPauseMenu } from './dolphin-pause-menu.tsx'
import { DolphinPerfReadout } from './dolphin-perf-readout.tsx'
import { useDolphinSession } from './dolphin-session-context.ts'

// How often the game's own save is read while playing: it's only uploaded when it changed
const keepSaveMs = 30_000
// One press of the pause buttons may be heard twice, from the frame and by the page's own look at the controllers:
// the menu is opened or closed once for presses this close together
const togglePauseMs = 400

/**
 * The screen of a GameCube or Wii game, over the player's frame: the pause menu, opened by the pause key or a
 * controller's pause buttons (which the frame sends the page rather than the game) or the menu button, and what runs while the game does: snapshots taken as it's
 * played, its own save kept, play time counted, and Back opening the menu rather than leaving the game
 */
export function DolphinPortal() {
  const { t } = useTranslation()
  const notify = useNotice()
  const rom = useRom()
  const navigation = useNavigation()
  const { preference } = usePreference()
  const keyboardMapping = useKeyboardMapping()
  const gamepadMapping = useGamepadMapping()
  const { exit, frame, game, keepGameSave, launched, onHostInput, saveSnapshot, stats } = useDolphinSession()
  const [visible, setVisible] = useShowGameOverlayContent()
  const opening = useRef(false)
  const lastToggle = useRef(0)

  usePlayTime(launched ? rom.id : undefined, () => !visible && game?.getStatus() === 'running')
  // The page's red, as beside the frame where the page keeps room for its scroll bar, is black while playing
  useBlackBarsWhilePlaying()

  async function show() {
    if (game?.getStatus() !== 'running' || opening.current) {
      return
    }
    opening.current = true
    try {
      setVisible(true)
      await attemptAsync(() => game.pause())
      // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
      keepGameSave()
    } finally {
      opening.current = false
    }
  }

  async function hide() {
    setVisible(false)
    await attemptAsync(async () => await game?.resume())
    frame?.focus()
  }

  async function leave() {
    setVisible(false)
    await exit({ reloadAfterExit: true })
  }

  // A game that ended by itself, as one that crashed, leaves no menu behind
  useEffect(() => {
    if (!launched) {
      setVisible(false)
    }
  }, [launched, setVisible])

  async function saveFromMenu() {
    try {
      await saveSnapshot('manual')
    } catch (error) {
      notify(t('emulator.snapshotFailed'))
      throw error
    }
  }

  // `button`: a controller's press, which may come twice (see togglePauseMs); a key's comes once
  const toggle = useEffectEvent(async (button = false) => {
    const now = performance.now()
    if (button && now - lastToggle.current < togglePauseMs) {
      return
    }
    if (button) {
      lastToggle.current = now
    }
    // With the menu open, the pause key goes back as Back does: from a page to the menu, and from the menu to the game
    if (visible) {
      cancel()
      return
    }
    await show()
  })

  // The pause key and buttons while the frame has the focus, as the game runs: the frame sends them here, and the game
  // doesn't get them
  const pauseButtons = getPauseButtons(gamepadMapping.$pause, gamepadMapping)
  const pauseKey = getKeyCodeFromName(keyboardMapping.$pause)
  const pauseButtonsKey = JSON.stringify(pauseButtons)
  useEffect(() => {
    if (!game) {
      return
    }
    const buttons: DolphinHostButton | undefined = pauseButtonsKey ? JSON.parse(pauseButtonsKey) : undefined
    // oxlint-disable-next-line typescript/no-floating-promises -- setHostInput answers for its own failures
    attemptAsync(() => game.setHostInput(getDolphinHostInput({ buttons, keyCode: pauseKey })))
    return onHostInput((input) => {
      // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
      toggle('button' in input)
    })
  }, [game, onHostInput, pauseButtonsKey, pauseKey])

  // The pause key on the page itself, as while the menu has the focus
  useEffect(() => {
    if (!launched) {
      return
    }
    const controller = new AbortController()
    function handleKeydown(event: KeyboardEvent) {
      if (getKeyNameFromCode(event.code) === keyboardMapping.$pause) {
        event.preventDefault()
        // Not also taken for Back by the page's own keys, which would go back twice
        event.stopPropagation()
        // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
        toggle()
      }
    }
    document.body.addEventListener('keydown', handleKeydown, { signal: controller.signal })
    return () => controller.abort()
  }, [keyboardMapping.$pause, launched])

  // A controller's pause buttons, as for every game
  const handleGamepadPress = useEffectEvent(async (event: { gamepad: Gamepad; button: number }) => {
    if (!launched) {
      return
    }
    const { buttons } = event.gamepad
    const buttonNameMap = {
      Down: gamepadMapping.input_player1_down_btn,
      L1: gamepadMapping.input_player1_l1_btn,
      L2: gamepadMapping.input_player1_l2_btn,
      L3: gamepadMapping.input_player1_l3_btn,
      R1: gamepadMapping.input_player1_r1_btn,
      R2: gamepadMapping.input_player1_r2_btn,
      R3: gamepadMapping.input_player1_r3_btn,
      Select: gamepadMapping.input_player1_select_btn,
      Start: gamepadMapping.input_player1_start_btn,
    }
    const expected = gamepadMapping.$pause.split(/\s+\+\s/u).map((name) => buttonNameMap[name])
    if (expected.every((code) => buttons[code]?.pressed)) {
      await toggle(true)
    }
  })
  useEffect(() => Gamepad.onPress(handleGamepadPress), [])

  // Back opens the ways to exit, and closing or reloading the tab asks first, as for every game
  const askToExit = useEffectEvent(() => {
    // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
    show()
  })
  useEffect(() => {
    if (!launched) {
      return
    }
    const release = holdBack(() => askToExit())
    function ask(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    globalThis.addEventListener('beforeunload', ask)
    return () => {
      release()
      globalThis.removeEventListener('beforeunload', ask)
    }
  }, [launched])

  useLayoutEffect(() => {
    if (navigation.state === 'loading') {
      // oxlint-disable-next-line typescript/no-floating-promises -- exit answers for its own failures
      exit()
    }
  }, [exit, navigation.state])

  // The volume set in the menu, which is every game's, given to the player
  useEffect(() => {
    if (!game) {
      return
    }
    return followVolume(() => {
      // oxlint-disable-next-line typescript/no-floating-promises -- setVolume answers for its own failures
      attemptAsync(() => game.setVolume(getDolphinVolume(getVolume())))
    })
  }, [game])

  // The game's own save, read every 30 seconds and when the page is hidden
  const keep = useEffectEvent(() => {
    // oxlint-disable-next-line typescript/no-floating-promises -- keepGameSave never throws
    keepGameSave()
  })
  useEffect(() => {
    if (!game) {
      return
    }
    const interval = setInterval(() => {
      if (game.getStatus() === 'running') {
        keep()
      }
    }, keepSaveMs)
    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        keep()
      }
    }
    globalThis.addEventListener('visibilitychange', handleVisibilityChange, { capture: true })
    return () => {
      clearInterval(interval)
      globalThis.removeEventListener('visibilitychange', handleVisibilityChange, { capture: true })
    }
  }, [game])

  // Snapshots taken as the game is played, every so often while it runs with the menu closed (Settings)
  const intervalSeconds = preference.emulator.autoSaveInterval
  const autoSave = useEffectEvent(async () => {
    if (game?.getStatus() === 'running' && !visible) {
      await attemptAsync(() => saveSnapshot('auto'))
    }
  })
  useEffect(() => {
    if (!game || intervalSeconds <= 0) {
      return
    }
    const interval = setInterval(() => {
      // oxlint-disable-next-line typescript/no-floating-promises -- autoSave answers for its own failures
      autoSave()
    }, intervalSeconds * 1000)
    return () => clearInterval(interval)
  }, [game, intervalSeconds])

  if (!launched) {
    return null
  }
  return (
    <RadixThemePortal>
      <div className='game-overlay-layer pointer-events-none fixed inset-0 z-10 overflow-hidden text-white *:pointer-events-auto'>
        {visible ? (
          <DolphinPauseMenu onClose={hide} onExit={leave} onSave={saveFromMenu} />
        ) : (
          <>
            <DolphinPerfReadout stats={stats} />
            <button
              aria-label={t('emulator.pause')}
              className='absolute top-3 left-3 flex size-10 items-center justify-center rounded-full bg-black/40 opacity-40 transition-opacity hover:opacity-100 focus:opacity-100'
              data-testid='dolphin-menu'
              onClick={show}
              title={t('emulator.pause')}
              type='button'
            >
              <span className='icon-[mdi--menu] size-6' />
            </button>
          </>
        )}
      </div>
    </RadixThemePortal>
  )
}
