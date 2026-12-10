import { useSyncExternalStore } from 'react'
import {
  type GameTuning,
  getStartTuning,
  type TestResult,
  type TuneStore,
  tuneKey,
  tuneStoreVersion,
  upgradeTuneStore,
} from '#@/emulator/auto-tune.ts'

// Auto-tuning's memory, kept in this browser: whether it's on, and what each game needed on this device (see
// emulator/auto-tune.ts). And the game playing now: the tuning it started with, and any steps taken since

const storageKey = 'retroassembly-auto-tune'

function load(): TuneStore {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null') as Partial<TuneStore> | null
    if (!kept) {
      return { cores: {}, enabled: true, games: {}, version: tuneStoreVersion }
    }
    const loaded = {
      cores: kept.cores ?? {},
      enabled: kept.enabled ?? true,
      games: kept.games ?? {},
      version: kept.version,
    }
    const upgraded = upgradeTuneStore(loaded)
    // Kept upgraded at once, so its levels are moved only the one time
    if (upgraded !== loaded) {
      globalThis.localStorage?.setItem(storageKey, JSON.stringify(upgraded))
    }
    return upgraded
  } catch {
    return { enabled: true, games: {}, version: tuneStoreVersion }
  }
}

let store = load()
// The game playing now, and its tuning: what its emulator is started with
let playing: { key: string; tuning: GameTuning } | undefined
// The game whose last step the player took back: no more are taken while it's played this time, or the same step would
// be taken again a moment later. Nothing of it is kept: the next time the game starts, it's tuned as ever
let undone: string | undefined
const listeners = new Set<() => void>()

function save(next: TuneStore) {
  store = next
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(next))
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

export function getTuneStore() {
  return store
}

/** Turns auto-tuning on or off on this device */
export function setAutoTuneEnabled(enabled: boolean) {
  save({ ...store, enabled })
}

/** Forgets what every game needed on this device, and what the device test found */
export function forgetTuning() {
  playing = undefined
  save({ ...store, cores: {}, games: {} })
}

/** Every game's tuning in `core` but those of other emulators */
function gamesOutside(core: string) {
  return Object.fromEntries(Object.entries(store.games).filter(([key]) => !key.startsWith(`${core}:`)))
}

/**
 * Keeps what a console's test found `core` needs on this device: the level all its games start at, so what each game
 * learned before is let go
 */
export function setTestedLevel(core: string, level: number, result?: TestResult) {
  if (playing?.key.startsWith(`${core}:`)) {
    playing = undefined
  }
  save({ ...store, cores: { ...store.cores, [core]: { at: Date.now(), level, result } }, games: gamesOutside(core) })
}

/** Puts `core` back to its default settings on this device: its test's finding and what its games learned are let go */
export function forgetCore(core: string) {
  if (playing?.key.startsWith(`${core}:`)) {
    playing = undefined
  }
  const { [core]: _forgotten, ...cores } = store.cores ?? {}
  save({ ...store, cores, games: gamesOutside(core) })
}

/**
 * The tuning `romId` plays with in `core` this time, worked out once as it starts (see getStartTuning) and kept for it,
 * so a step up being tried is remembered as tried
 */
export function startTuning(core: string, romId: string) {
  const key = tuneKey(core, romId)
  if (playing?.key !== key) {
    const tuning = getStartTuning(store, { core, romId }, Date.now())
    playing = { key, tuning }
    save({ ...store, games: { ...store.games, [key]: tuning } })
  }
  return playing.tuning
}

/** Sets the tuning of the game playing now, which its emulator takes when next started */
export function setPlayingTuning(core: string, romId: string, tuning: GameTuning) {
  const key = tuneKey(core, romId)
  playing = { key, tuning }
  save({ ...store, games: { ...store.games, [key]: tuning } })
}

/** Lets go of the game playing now: the next time it starts, its tuning is worked out afresh */
export function endTuning() {
  playing = undefined
  undone = undefined
}

/** Takes no more steps for the game while it's played this time: the player took the last one back */
export function holdTuningForNow(core: string, romId: string) {
  undone = tuneKey(core, romId)
}

/** Whether the player took a step back for the game, this time it's played */
export function isTuningHeldForNow(core: string, romId: string) {
  return undone === tuneKey(core, romId)
}

/** Auto-tuning's memory, as it changes */
export function useTuneStore() {
  return useSyncExternalStore(subscribe, getTuneStore, getTuneStore)
}

/** The tuning `romId` plays with in `core` now, as it changes */
export function usePlayingTuning(core: string, romId: string) {
  const current = useTuneStore()
  const own = current.games[tuneKey(core, romId)]
  return playing?.key === tuneKey(core, romId) ? playing.tuning : own
}
