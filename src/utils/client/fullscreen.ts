// The browser's fullscreen, as the app uses it: always the whole page, the game with it, never the game's canvas alone.
// A browser allows it only just after a press and may refuse it even then, as an iPhone does; a refusal is let go, and
// the page carries on as it is
import { asksForFullscreen, type Preference } from '#@/constants/preference.ts'

/** Whether the page is fullscreen */
export function inFullscreen() {
  return Boolean(globalThis.document?.fullscreenElement)
}

export async function enterFullscreen() {
  if (inFullscreen()) {
    return
  }
  try {
    await document.body.requestFullscreen?.()
  } catch {
    // The browser said no
  }
}

export async function leaveFullscreen() {
  if (!inFullscreen()) {
    return
  }
  try {
    await document.exitFullscreen()
  } catch {
    // Already left
  }
}

export async function toggleFullscreen() {
  await (inFullscreen() ? leaveFullscreen() : enterFullscreen())
}

/** Whether a game started now should take the page fullscreen: the player's setting asks for it, and it isn't already */
export function wantsGameFullscreen(setting: Preference['emulator']['fullscreen']) {
  return asksForFullscreen(setting) && !inFullscreen()
}

/**
 * Fullscreen as a game starts, where the player's setting asks for it. Called in the press that starts the game, and
 * not waited for: the game starts all the same
 */
export function enterGameFullscreen(setting: Preference['emulator']['fullscreen']) {
  if (wantsGameFullscreen(setting)) {
    // oxlint-disable-next-line typescript/no-floating-promises -- enterFullscreen can't fail
    enterFullscreen()
  }
}

/** Leaves fullscreen without waiting for it, where nothing that follows depends on it */
export function dropFullscreen() {
  // oxlint-disable-next-line typescript/no-floating-promises -- leaveFullscreen can't fail
  leaveFullscreen()
}

/** Calls back each time the page goes into or out of fullscreen, or only the next time with once; returns what stops it */
export function onFullscreenChange(callback: () => void, { once = false } = {}) {
  function listener() {
    if (once) {
      stop()
    }
    callback()
  }
  function stop() {
    document.removeEventListener('fullscreenchange', listener)
  }
  document.addEventListener('fullscreenchange', listener)
  return stop
}
