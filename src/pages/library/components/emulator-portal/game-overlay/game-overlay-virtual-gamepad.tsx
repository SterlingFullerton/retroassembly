import { clsx } from 'clsx'
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { twMerge } from 'tailwind-merge'
import { hasOnScreenKeypad } from '#@/consoles/pads.ts'
import { resolveConsole } from '#@/consoles/registry.ts'
import { isLinked, subscribeLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import { useEmulatorLaunched } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useGameRotation } from '#@/pages/library/hooks/use-game-rotation.ts'
import { useGamepads } from '#@/pages/library/hooks/use-gamepads.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { useTouchControls } from '#@/pages/library/hooks/use-touch-controls.ts'
import { useGameOverlay } from '../hooks/use-game-overlay.ts'
import { ConsoleControls } from './console-controls.tsx'
import { VirtualGamepadButton } from './virtual-gamepad-button.tsx'

type HoldCommand = 'FAST_FORWARD_HOLD' | 'REWIND'

async function waitForAnimationFrame() {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

interface VirtualGamepadCommandButtonProps {
  children: ReactNode
  className?: string
  command: HoldCommand
  title: string
}

function VirtualGamepadCommandButton({
  children,
  className,
  command,
  title,
}: Readonly<VirtualGamepadCommandButtonProps>) {
  const { emulator } = useSession()
  const commandLoop = useRef<Promise<void> | undefined>(undefined)
  const pressing = useRef(false)

  async function runCommandLoop() {
    while (pressing.current) {
      await waitForAnimationFrame()
      if (pressing.current) {
        emulator?.sendCommand(command)
      }
    }
  }

  function handleVirtualPressStart() {
    if (pressing.current) {
      return
    }

    pressing.current = true
    commandLoop.current = runCommandLoop()
  }

  function handleVirtualPressEnd() {
    pressing.current = false
  }

  useEffect(
    () => () => {
      pressing.current = false
    },
    [],
  )

  return (
    <VirtualGamepadButton
      className={className}
      onVirtualPressEnd={handleVirtualPressEnd}
      onVirtualPressStart={handleVirtualPressStart}
      title={title}
    >
      {children}
    </VirtualGamepadButton>
  )
}

// Sizes the game to the space above the on-screen controls, so they don't cover the DS touchscreen, or to the whole
// screen while they're hidden. Only the element's CSS height is set: RetroArch sizes the picture from it in device
// pixels, and resizing the picture here as well leaves the two out of step, which zooms the game in.
function useFitGameAboveControls(enabled: boolean, controls: RefObject<HTMLDivElement | null>) {
  const { emulator } = useSession()

  useEffect(() => {
    const canvas = emulator?.getCanvas()
    if (!enabled || !emulator || !canvas) {
      return
    }

    function fit() {
      if (!emulator || !canvas) {
        return
      }
      const rect = controls.current?.getBoundingClientRect()
      const viewportHeight = globalThis.visualViewport?.height ?? globalThis.innerHeight
      // In landscape the controls are at the sides, so the game has the whole height
      const landscape = globalThis.matchMedia('(orientation: landscape)').matches
      const height = Math.floor(
        rect && rect.height > 0 && !landscape ? Math.min(viewportHeight, rect.top) : viewportHeight,
      )
      if (canvas.offsetHeight !== height) {
        canvas.style.height = `${height}px`
      }
    }

    fit()
    // The emulator's startup resize leaves RetroArch drawing for a different canvas size; a resize event makes it measure again
    globalThis.dispatchEvent(new Event('resize'))
    const abortController = new AbortController()
    globalThis.addEventListener('resize', fit, { signal: abortController.signal })
    globalThis.visualViewport?.addEventListener('resize', fit, { signal: abortController.signal })
    // Fit again whenever the canvas or the controls change size
    const resizeObserver = new ResizeObserver(fit)
    for (const element of [canvas, controls.current]) {
      if (element) {
        resizeObserver.observe(element)
      }
    }
    return () => {
      abortController.abort()
      resizeObserver.disconnect()
      canvas.style.height = '100%'
    }
  }, [enabled, emulator, controls])
}

// Pause, rewind, fast forward and the other icons in the top bar: each a square a finger can hit, a little narrower on
// phones under 375 points wide so the longest bar still fits
const barIcon = 'size-11 rounded max-[374px]:portrait:w-9'

export function GameOverlayVirtualGamepad() {
  const { connected } = useGamepads()
  const [gamepadVisible, setGamepadVisible] = useState(!connected)
  // A controller picked up mid-game puts the on-screen controls away, and one put down brings them back: a browser
  // only reports a controller once a button on it is pressed, which is after the game has started. The toggle in the
  // top bar still shows or hides them after that
  const [wasConnected, setWasConnected] = useState(connected)
  if (wasConnected !== connected) {
    setWasConnected(connected)
    setGamepadVisible(!connected)
  }
  const { show } = useGameOverlay()
  const touchControls = useTouchControls()
  const [launched] = useEmulatorLaunched()
  const rom = useRom()
  const { preference } = usePreference()
  // A linked game has neither rewind nor fast forward: its consoles keep in step
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  const rewindEnabled = (rom ? preference.emulator.platform[rom.platform].rewindEnabled : true) && !linked
  const { t } = useTranslation()
  const { core } = useSession()
  // Which controls this game gets, and whether Select inserts a coin, are set per console and emulator in the console
  // registry (src/consoles)
  const { coin: isArcade, controls } = rom ? resolveConsole(rom.platform, core) : { coin: false, controls: 'generic' }
  const [keypadOpen, setKeypadOpen] = useState(false)
  const closeKeypad = useCallback(() => setKeypadOpen(false), [])
  // In portrait the game is kept above the DS's controls, and above the WonderSwan's and Lynx's, whose picture is
  // tall when rotated for a game played upright
  const controlsTop = useRef<HTMLDivElement>(null)
  // A turned game fills the screen instead (see rotateGame)
  const [rotation] = useGameRotation(rom?.id)
  useFitGameAboveControls(
    launched && rotation === 'none' && ['ds', 'lynx', 'wonderswan'].includes(controls),
    controlsTop,
  )

  if (!launched) {
    return
  }

  return (
    <div
      className={twMerge(
        'fixed inset-0 block touch-none',
        // Shown by how the game is played, not the screen's size (see useTouchControls)
        clsx({ hidden: !touchControls }),
        // The DS bottom screen is a touchscreen, so touches outside the buttons must reach the game
        clsx({ 'pointer-events-none! *:pointer-events-auto': controls === 'ds' }),
      )}
    >
      <div className='top-safe p-x-2 absolute inset-x-0 flex'>
        <VirtualGamepadButton
          className={twMerge(barIcon, 'left-safe absolute', clsx({ hidden: !gamepadVisible }))}
          onClick={async () => await show()}
        >
          <span className='icon-[mdi--pause]' />
        </VirtualGamepadButton>
        {/* The ColecoVision's and Atari 5200's keypads open from beside pause */}
        {hasOnScreenKeypad(controls) ? (
          <VirtualGamepadButton
            className={twMerge(
              barIcon,
              'left-safe-offset-11 absolute',
              clsx({ 'bg-[#ff9a4a] text-[#3a1a00]': keypadOpen, hidden: !gamepadVisible }),
            )}
            onClick={() => setKeypadOpen(!keypadOpen)}
            title={t('onScreen.keypad')}
          >
            <span className='icon-[mdi--dialpad]' />
          </VirtualGamepadButton>
        ) : null}

        {/* Rewind and fast forward aren't buttons of the console, so they sit up here with pause rather than among its
            controls */}
        <div className='right-safe absolute flex'>
          {rewindEnabled ? (
            <VirtualGamepadCommandButton
              className={twMerge(barIcon, clsx({ hidden: !gamepadVisible }))}
              command='REWIND'
              title={t('emulator.rewind')}
            >
              <span className='icon-[mdi--rewind]' />
            </VirtualGamepadCommandButton>
          ) : null}
          {linked ? null : (
            <VirtualGamepadCommandButton
              className={twMerge(barIcon, clsx({ hidden: !gamepadVisible }))}
              command='FAST_FORWARD_HOLD'
              title={t('emulator.fastForward')}
            >
              <span className='icon-[mdi--fast-forward]' />
            </VirtualGamepadCommandButton>
          )}
          <VirtualGamepadButton
            className={barIcon}
            onClick={() => setGamepadVisible(!gamepadVisible)}
            title={t('onScreen.toggleControls')}
          >
            <span className='icon-[mdi--gamepad-square]' />
          </VirtualGamepadButton>
        </div>
      </div>

      <ConsoleControls
        coin={isArcade}
        core={core}
        keypadOpen={keypadOpen}
        kind={controls}
        onKeypadClose={closeKeypad}
        top={controlsTop}
        visible={gamepadVisible}
      />
    </div>
  )
}
