import { useEffect, useMemo } from 'react'
import { resolveConsole } from '#@/consoles/registry.ts'
import { hostKeys } from '#@/emulator/adapter.ts'
import { getConsoleKeys } from '#@/input/console-keys.ts'
import { getConsoleKeyInputs, standardButton, stickAxes } from '#@/input/guest-pad.ts'
import { useShowGameOverlayContent } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useKeyboardMapping } from '#@/pages/library/hooks/use-keyboard-mapping.ts'
import { useSharing } from '#@/pages/library/hooks/use-play-together.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { getKeyNameFromCode } from '#@/pages/library/utils/keyboard.ts'

/**
 * The host's game keys while they play from a seat other than the first. The emulator reads its own keys only for the
 * first player, so they're kept from it here and held as a controller at the host's seat instead (see setHostSeat),
 * the way a guest's keys are. Other keys, such as pause and fast forward, are left to it
 */
export function HostSeatKeys() {
  const sharing = useSharing()
  const seated = sharing.stage === 'sharing' && sharing.host !== 1
  const keyboard = useKeyboardMapping()
  const { preference } = usePreference()
  const { core } = useSession()
  const rom = useRom()
  const [menuShown] = useShowGameOverlayContent()
  const ownKeys = rom ? preference.input.consoleKeys?.[rom.platform] : undefined
  const inputs = useMemo(() => {
    if (!rom) {
      return
    }
    try {
      return getConsoleKeyInputs(getConsoleKeys(resolveConsole(rom.platform, core), keyboard, ownKeys))
    } catch {
      // A console this app doesn't know has no keys to move
    }
  }, [rom, core, keyboard, ownKeys])

  useEffect(() => {
    if (!seated || !inputs || menuShown) {
      return
    }
    const sticksHeld = new Set<string>()
    function handleKey(event: KeyboardEvent) {
      const name = getKeyNameFromCode(event.code)
      const button = inputs?.buttons.get(name)
      const stick = inputs?.sticks.has(name)
      if (!button && !stick) {
        return
      }
      // Kept from the emulator, which would play it as the first player
      event.stopImmediatePropagation()
      event.preventDefault()
      const down = event.type === 'keydown'
      if (button) {
        if (down) {
          hostKeys.buttons.add(standardButton[button])
        } else {
          hostKeys.buttons.delete(standardButton[button])
        }
      } else {
        if (down) {
          sticksHeld.add(name)
        } else {
          sticksHeld.delete(name)
        }
        hostKeys.axes = stickAxes(sticksHeld, inputs?.sticks ?? new Map())
      }
    }
    // Let go of as the window loses the keys, whose release goes elsewhere
    function letGo() {
      hostKeys.buttons.clear()
      sticksHeld.clear()
      hostKeys.axes = [0, 0, 0, 0]
    }
    const abortController = new AbortController()
    const { signal } = abortController
    globalThis.addEventListener('keydown', handleKey, { capture: true, signal })
    globalThis.addEventListener('keyup', handleKey, { capture: true, signal })
    globalThis.addEventListener('blur', letGo, { signal })
    return () => {
      abortController.abort()
      letGo()
    }
  }, [seated, inputs, menuShown])

  return null
}
