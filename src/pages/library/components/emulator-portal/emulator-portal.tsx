import { useEffect, useEffectEvent, useLayoutEffect } from 'react'
import { useNavigation } from 'react-router'
import { RadixThemePortal } from '#@/pages/components/radix-theme-portal.tsx'
import { useEmulatorLaunched } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { holdBack } from '#@/pages/library/hooks/use-cross-origin-isolated-navigation.ts'
import { GameAnimatePresence } from './game-animate-presence.tsx'
import { GameOverlay } from './game-overlay/game-overlay.tsx'
import { useGameOverlay } from './hooks/use-game-overlay.ts'

export function EmulatorPortal() {
  const navigation = useNavigation()
  const { exit } = useSession()
  const [launched] = useEmulatorLaunched()
  const { showExit } = useGameOverlay()

  // While a game runs, the browser's Back (or Forward) opens the menu's ways to exit instead of leaving the game, and
  // closing or reloading the tab asks first: either could end the game, and everyone's playing it with you, unsaved
  const askToExit = useEffectEvent(() => {
    // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
    showExit()
  })
  useEffect(() => {
    if (launched) {
      return holdBack(() => askToExit())
    }
  }, [launched])
  useEffect(() => {
    if (!launched) {
      return
    }
    function ask(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    globalThis.addEventListener('beforeunload', ask)
    return () => globalThis.removeEventListener('beforeunload', ask)
  }, [launched])

  useLayoutEffect(() => {
    if (navigation.state === 'loading') {
      ;(async () => {
        await exit()
      })()
    }
    document.body.style.removeProperty('overflow')
  }, [exit, navigation.state])

  return (
    <RadixThemePortal>
      <GameOverlay />
      <GameAnimatePresence />
    </RadixThemePortal>
  )
}
