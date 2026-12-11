import { useEffect, useRef } from 'react'
import { type BlockerFunction, NavigationType, useBlocker, useLocation } from 'react-router'
import { useConsoleOrigins } from '#@/pages/library/components/emulator-portal/hooks/use-linked-plan.ts'
import { isSentCrossOriginIsolated } from '#@/utils/isomorphic/cross-origin-isolation.ts'

// Whether this page was loaded with cross-origin isolation, known once the page knows whether linked games are offered
// (the hook's first run, on the page as loaded). It can't change without loading a page in full
let documentIsolated: boolean | undefined

// What Back does while a game runs, in place of leaving it (see EmulatorPortal). Kept here because a router has one
// blocker and no more: a second one, on the game's page, took this one's place there, and a link away from a PSP game
// then stayed on a page still isolated, where art and videos from elsewhere can't load
let backWhilePlaying: (() => void) | undefined

/** Has Back (and Forward) call `handler` instead of leaving the page, until the function it returns is called */
export function holdBack(handler: () => void) {
  backWhilePlaying = handler
  return () => {
    if (backWhilePlaying === handler) {
      backWhilePlaying = undefined
    }
  }
}

/**
 * Moving between an isolated game page (the PSP's) and any other page loads the new page in full, so it gets the
 * headers it needs or drops the ones it doesn't. Links, searches, the gamepad and Back all go through here
 */
export function useCrossOriginIsolatedNavigation() {
  const action = useRef<string>('')
  const reloadAfterPop = useRef(false)
  const location = useLocation()
  // Where linked games are offered, the pages of consoles whose linked games use threads are isolated too
  const linkedGames = useConsoleOrigins().length > 0
  documentIsolated ??=
    globalThis.location === undefined ? false : isSentCrossOriginIsolated(globalThis.location.pathname, linkedGames)

  function shouldBlock({ historyAction, nextLocation }: Parameters<BlockerFunction>[0]) {
    // A game that's running keeps Back for its menu, wherever Back would have gone
    if (backWhilePlaying && historyAction === NavigationType.Pop) {
      action.current = 'HELD'
      return true
    }
    const crosses = isSentCrossOriginIsolated(nextLocation.pathname, linkedGames) !== documentIsolated
    if (crosses) {
      action.current = historyAction
    }
    return crosses
  }
  const blocker = useBlocker(shouldBlock)

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return
    }
    if (action.current === 'HELD') {
      blocker.reset()
      backWhilePlaying?.()
      return
    }
    const { hash, pathname, search } = blocker.location
    const url = `${pathname}${search}${hash}`
    if (action.current === 'POP') {
      // Back and Forward have already moved through the history; the page there is loaded once it's reached
      reloadAfterPop.current = true
      blocker.proceed()
    } else if (action.current === 'REPLACE') {
      globalThis.location.replace(url)
    } else {
      globalThis.location.assign(url)
    }
  }, [blocker])

  // After every render, so it runs once Back or Forward has reached the page
  useEffect(() => {
    if (reloadAfterPop.current && globalThis.location.pathname === location.pathname) {
      reloadAfterPop.current = false
      globalThis.location.reload()
    }
  })
}
