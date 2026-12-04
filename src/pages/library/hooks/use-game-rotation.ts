import { useSyncExternalStore } from 'react'
import type { GameRotation } from '#@/emulator/rotate-game.ts'

// How a game's picture is turned, kept on this device for each game: it's how the screen is held here, and only a few
// DS games, played on their side like a book, are turned at all

function keyOf(romId: string) {
  return `retroassembly-rotation:${romId}`
}
const listeners = new Set<() => void>()

function read(romId: string): GameRotation {
  try {
    const value = localStorage.getItem(keyOf(romId))
    return value === 'left' || value === 'right' ? value : 'none'
  } catch {
    return 'none'
  }
}

function write(romId: string, rotation: GameRotation) {
  try {
    if (rotation === 'none') {
      localStorage.removeItem(keyOf(romId))
    } else {
      localStorage.setItem(keyOf(romId), rotation)
    }
  } catch {}
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** How the game `romId` is turned on this device, and a way to set it */
export function useGameRotation(romId: string | undefined) {
  const rotation = useSyncExternalStore(
    subscribe,
    () => (romId ? read(romId) : 'none'),
    () => 'none' as const,
  )
  function setRotation(next: GameRotation) {
    if (romId) {
      write(romId, next)
    }
  }
  return [rotation, setRotation] as const
}
