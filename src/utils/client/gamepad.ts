import { pull } from 'es-toolkit'
import { GamepadListener } from 'gamepad.js'

interface GamepadButtonEvent {
  button: number
  gamepad: Gamepad
  index: number
  pressed: boolean
  value: number
}

type Timer = ReturnType<typeof setTimeout>

/** The controller chosen as player 1 on this device: known by its name and mapping, as the browser's number for it changes */
export interface ChosenController {
  id: string
  /** Its number when it was chosen: which of two of the same kind, while that still holds */
  index: number
  mapping: string
}

const chosenKey = 'retroassembly-player-one-controller'
const chosenListeners = new Set<() => void>()

function loadChosen(): ChosenController | undefined {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(chosenKey) ?? 'null') as ChosenController | null
    return kept?.id ? kept : undefined
  } catch {
    return undefined
  }
}

let chosen = loadChosen()

/** The controller chosen as player 1 on this device, if one was */
export function getChosenController() {
  return chosen
}

/** Chooses `gamepad` as player 1 on this device, or the first connected again with none */
export function chooseController(gamepad: Pick<Gamepad, 'id' | 'index' | 'mapping'> | undefined) {
  chosen = gamepad ? { id: gamepad.id, index: gamepad.index, mapping: gamepad.mapping } : undefined
  try {
    if (chosen) {
      globalThis.localStorage?.setItem(chosenKey, JSON.stringify(chosen))
    } else {
      globalThis.localStorage?.removeItem(chosenKey)
    }
  } catch {}
  for (const listener of chosenListeners) {
    listener()
  }
}

/** Hears the choice of player 1's controller change */
export function onChosenController(listener: () => void) {
  chosenListeners.add(listener)
  return () => {
    chosenListeners.delete(listener)
  }
}

/** Whether `gamepad` is the one chosen as player 1 */
function isChosen(gamepad: Gamepad | null | undefined, choice: ChosenController) {
  return Boolean(gamepad?.connected) && gamepad?.id === choice.id && gamepad.mapping === choice.mapping
}

/**
 * The controller player 1 plays with, of `gamepads` (the browser's list): the one chosen on this device while it's
 * connected (of two alike, the one with its number), or else the first one connected, wherever the browser lists it
 */
export function pickPlayerOne(gamepads: readonly (Gamepad | null)[]) {
  const choice = chosen
  if (choice) {
    const alike = gamepads.filter((gamepad) => isChosen(gamepad, choice))
    const found = alike.find((gamepad) => gamepad?.index === choice.index) ?? alike[0]
    if (found) {
      return found
    }
  }
  return gamepads.find((gamepad) => gamepad?.connected) ?? undefined
}

/**
 * The controller that drives menus and settings, and plays as player 1: the one chosen on this device (see Settings ›
 * Controls), or with none chosen or connected, the first one connected
 */
export function getActiveGamepad() {
  let gamepads: (Gamepad | null)[] = []
  // A page the browser doesn't allow controllers on throws
  try {
    gamepads = navigator.getGamepads?.() ?? []
  } catch {}
  return pickPlayerOne(gamepads)
}

export const Gamepad = {
  callbacksMap: {} as Record<string, ((event: GamepadButtonEvent) => void)[]>,
  initialized: false,
  timers: {} as Record<number, Timer>,

  handleButton(event: { detail: GamepadButtonEvent }) {
    const { button, index, pressed } = event.detail
    if (index !== getActiveGamepad()?.index) {
      return
    }

    if (pressed) {
      Gamepad.trigger('press', event.detail)
      Gamepad.trigger('down', event.detail)
      Gamepad.startRepeat(button, event.detail)
    } else {
      Gamepad.stopRepeat(button)
      Gamepad.trigger('up', event.detail)
    }
  },

  trigger(eventName: string, detail: GamepadButtonEvent) {
    const callbacks = Gamepad.callbacksMap[eventName]
    if (callbacks) {
      for (const callback of callbacks) {
        callback(detail)
      }
    }
  },

  initialize() {
    if (typeof globalThis.navigator?.getGamepads !== 'function') {
      return
    }
    if (Gamepad.initialized) {
      return
    }
    const listener = new GamepadListener({ button: { analog: false } })
    listener.start()
    Gamepad.initialized = true
    listener.on('gamepad:button', Gamepad.handleButton.bind(Gamepad))
    // A controller that drops while a button is held never says the button was let go
    listener.on('gamepad:disconnected', Gamepad.stopRepeats.bind(Gamepad))
    document.addEventListener('visibilitychange', Gamepad.stopRepeats.bind(Gamepad))
  },

  onButtonDown(callback: (event: GamepadButtonEvent) => void) {
    const eventName = 'down'
    Gamepad.callbacksMap[eventName] ??= []
    Gamepad.callbacksMap[eventName].push(callback)
    const callbacks = Gamepad.callbacksMap[eventName]
    this.initialize()
    return () => {
      pull(callbacks, [callback])
    }
  },

  onButtonUp(callback: (event: GamepadButtonEvent) => void) {
    const eventName = 'up'
    Gamepad.callbacksMap[eventName] ??= []
    Gamepad.callbacksMap[eventName].push(callback)
    const callbacks = Gamepad.callbacksMap[eventName]
    this.initialize()
    return () => {
      pull(callbacks, [callback])
    }
  },

  onPress(callback: (event: GamepadButtonEvent) => void) {
    const eventName = 'press'
    Gamepad.callbacksMap[eventName] ??= []
    Gamepad.callbacksMap[eventName].push(callback)
    const callbacks = Gamepad.callbacksMap[eventName]
    this.initialize()
    return () => {
      pull(callbacks, [callback])
    }
  },

  startRepeat(button: number, detail: GamepadButtonEvent) {
    Gamepad.stopRepeat(button)
    Gamepad.timers[button] = setTimeout(() => {
      Gamepad.timers[button] = setInterval(() => {
        // Repeated only while the button is still held on a controller that's still there
        const gamepad = navigator.getGamepads?.()[detail.index]
        if (!gamepad?.connected || !gamepad.buttons[button]?.pressed) {
          Gamepad.stopRepeat(button)
          return
        }
        Gamepad.trigger('down', detail)
      }, 100)
    }, 500)
  },

  stopRepeats() {
    for (const button of Object.keys(Gamepad.timers)) {
      Gamepad.stopRepeat(Number(button))
    }
  },

  stopRepeat(button: number) {
    if (Gamepad.timers[button]) {
      clearTimeout(Gamepad.timers[button])
      clearInterval(Gamepad.timers[button])
      delete Gamepad.timers[button]
    }
  },
}
