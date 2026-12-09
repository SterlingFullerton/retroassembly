import { useSyncExternalStore } from 'react'
import { getChosenController, onChosenController, pickPlayerOne } from '#@/utils/client/gamepad.ts'

function subscribe(callback) {
  const abortController = new AbortController()
  globalThis.addEventListener('gamepadconnected', callback, { signal: abortController.signal })
  globalThis.addEventListener('gamepaddisconnected', callback, { signal: abortController.signal })
  const offChosen = onChosenController(callback)
  return () => {
    abortController.abort()
    offChosen()
  }
}

const identities = ['id', 'index', 'connected']
function isSameGamepad(gamepad1, gamepad2) {
  if (gamepad1 === gamepad2 || (!gamepad1 && !gamepad2)) {
    return true
  }
  if (gamepad1 && gamepad2) {
    return identities.every((identity) => gamepad1[identity] === gamepad2[identity])
  }
  return false
}

function isSameGamepads(gamepads1, gamepads2) {
  if (gamepads1?.length !== gamepads2?.length) {
    return false
  }
  if (gamepads1 && gamepads2) {
    for (const [i, gamepad1] of gamepads1.entries()) {
      if (!isSameGamepad(gamepad1, gamepads2[i])) {
        return false
      }
    }
    return true
  }
  return false
}

let snapshot: (Gamepad | null)[]
function getSnapshot() {
  try {
    const gamepads = navigator.getGamepads?.()
    if (!isSameGamepads(gamepads, snapshot)) {
      snapshot = gamepads
    }
    return snapshot
  } catch {
    return null
  }
}

function subscribeChosen(callback: () => void) {
  return onChosenController(callback)
}

export function useGamepads() {
  const gamepads = useSyncExternalStore(subscribe, getSnapshot, () => null)
  const chosen = useSyncExternalStore(subscribeChosen, getChosenController, getChosenController)
  // Player 1's, as the menus use (see getActiveGamepad): the one chosen, or the first connected, not always the first listed
  const gamepad = gamepads ? pickPlayerOne(gamepads) : undefined
  const connected = Boolean(gamepads?.some((gamepad) => gamepad?.connected))
  return { chosen, connected, gamepad, gamepads }
}
