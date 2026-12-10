import { useSyncExternalStore } from 'react'
import type { TestedCore } from '#@/emulator/auto-tune.ts'

// What each console's speed test found on this device, kept in this browser by its emulator: the settings it
// recommends, and how the test ran (see emulator/auto-tune.ts). It only tells: no game is started any differently for it

const storageKey = 'retroassembly-speed-tests'
// What auto-tuning kept, before recommendations took its place: the levels games were started at, let go for good
const retiredKey = 'retroassembly-auto-tune'

type SpeedTests = Record<string, TestedCore | undefined>

function load(): SpeedTests {
  try {
    globalThis.localStorage?.removeItem(retiredKey)
    return (JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null') as SpeedTests | null) ?? {}
  } catch {
    return {}
  }
}

let tests = load()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getTests() {
  return tests
}

/** Keeps what a console's test found for `core` on this device, as of now */
export function setTested(core: string, found: Omit<TestedCore, 'at'>) {
  tests = { ...tests, [core]: { ...found, at: Date.now() } }
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(tests))
  } catch {}
  for (const listener of listeners) {
    listener()
  }
}

/** What every console's test found on this device, as it changes */
export function useSpeedTests() {
  return useSyncExternalStore(subscribe, getTests, getTests)
}
