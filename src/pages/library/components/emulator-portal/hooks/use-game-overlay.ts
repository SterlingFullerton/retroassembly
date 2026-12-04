import { delay } from 'es-toolkit'
import { useGameOverlayPage, useIsGameOverlayPendingAtom, useShowGameOverlayContent } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { focusPauseMenu, type PauseMenuPage } from '#@/pages/library/components/pause-menu/pause-menu.tsx'
import { focus } from '#@/pages/library/utils/spatial-navigation.ts'
import { useGameStates } from './use-game-states.ts'

// Whether the menu's ways to exit were opened straight from the game (the Exit button or the browser's Back) rather than
// from the menu: going back from them then returns to the game, as it was before, not to the menu
let exitFromGame = false

export function useGameOverlay() {
  const [visible, setVisible] = useShowGameOverlayContent()
  const [isPending, setIsPending] = useIsGameOverlayPendingAtom()
  const [page, setPage] = useGameOverlayPage()
  const { emulator } = useSession()
  const { reloadStates } = useGameStates()

  async function show() {
    if (emulator) {
      const status = emulator.getStatus()
      if (status === 'running' || status === 'paused') {
        emulator.pause()
        // The menu always opens on its own page, not its saves
        exitFromGame = false
        setPage('main')
        setVisible(true)
        await reloadStates()
      }
    }
  }

  async function hide() {
    if (isPending) {
      return
    }
    setVisible(false)
    focus('canvas')
    await delay(100)
    emulator?.resume()
  }

  /**
   * Opens the menu on its ways to exit, which ask which way before anything's left: for the Exit button and the browser's
   * Back, so a press of either never ends the game by accident
   */
  async function showExit() {
    await show()
    await open('exit')
    exitFromGame = true
  }

  /** Opens a page of the menu, with the focus on its first item */
  async function open(next: Exclude<PauseMenuPage, 'main'>) {
    setPage(next)
    await delay(0)
    focusPauseMenu(next)
  }

  /** Goes back from a page to the menu, with the focus on the item that opened it */
  async function back() {
    if (page === 'exit' && exitFromGame) {
      exitFromGame = false
      await hide()
      return
    }
    const from = page
    setPage('main')
    await delay(0)
    focusPauseMenu('main', from)
  }

  // The pause key or buttons go back from the saves or the settings, and close the menu from its own page
  async function toggle() {
    if (visible && page !== 'main') {
      await back()
      return
    }
    await (visible ? hide() : show())
  }

  return { back, hide, isPending, open, page, setIsPending, show, showExit, toggle, visible }
}
