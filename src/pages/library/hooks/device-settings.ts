import { useSyncExternalStore } from 'react'
import type { CoreName } from '#@/constants/core.ts'
import type { PlatformName } from '#@/constants/platform.ts'
import { defaultPreference, type Preference, type PreferenceSnippet } from '#@/constants/preference.ts'

// Settings kept on this device rather than with the account: each emulator's options and the shaders, which suit one
// device's speed and screen and not another's. A phone can run a game at a lower resolution while a computer runs it at
// full, each from the same account. Every device starts at the app's own defaults; what the account held for these
// before is no longer read. The rest of the settings stay with the account

export interface DeviceSettings {
  /** Each emulator's options changed here, by name */
  core: Partial<Record<CoreName, Record<string, string>>>
  /** Each console's own shader, or 'inherit' for the one for all consoles */
  platformShaders: Partial<Record<PlatformName, string>>
  /** The shader for all consoles, '' for none */
  shader?: string
}

const storageKey = 'retroassembly-device-settings'
const empty: DeviceSettings = { core: {}, platformShaders: {} }

function load(): DeviceSettings {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null') as Partial<DeviceSettings> | null
    return { core: kept?.core ?? {}, platformShaders: kept?.platformShaders ?? {}, shader: kept?.shader }
  } catch {
    return empty
  }
}

let settings = load()
const listeners = new Set<() => void>()

function save(next: DeviceSettings, { quiet = false } = {}) {
  settings = next
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(next))
  } catch {}
  if (!quiet) {
    for (const listener of listeners) {
      listener()
    }
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSettings() {
  return settings
}

/** This device's settings, as they change */
export function useDeviceSettings() {
  return useSyncExternalStore(subscribe, getSettings, getSettings)
}

/** `core`'s options on this device: the app's defaults, with any changed here over them */
export function getDeviceCoreOptions(core: CoreName, device = settings) {
  return { ...defaultPreference.emulator.core[core], ...device.core[core] }
}

/** `preference` with this device's settings in place of the account's */
export function withDeviceSettings(preference: Preference, device: DeviceSettings): Preference {
  const cores = new Set([...Object.keys(defaultPreference.emulator.core), ...Object.keys(device.core)]) as Set<CoreName>
  const core: Preference['emulator']['core'] = {}
  for (const name of cores) {
    core[name] = getDeviceCoreOptions(name, device)
  }
  const platform = { ...preference.emulator.platform }
  for (const name of Object.keys(platform) as PlatformName[]) {
    platform[name] = {
      ...platform[name],
      shader: device.platformShaders[name] ?? defaultPreference.emulator.platform[name]?.shader,
    }
  }
  return {
    ...preference,
    emulator: { ...preference.emulator, core, platform, shader: device.shader ?? defaultPreference.emulator.shader },
  }
}

/**
 * A change to the settings, parted: what's kept on this device, which is saved here, and the rest, for the account.
 * The rest is nothing when the change was all this device's. `quiet` saves without telling whoever shows the settings,
 * for a shader picked while a game runs, which the game's page takes only once the game's left (see deferred-shaders.ts)
 */
export function saveDeviceSettings(change: PreferenceSnippet, { quiet = false } = {}): PreferenceSnippet | undefined {
  const emulator = change?.emulator
  if (!emulator) {
    return change
  }
  const { core, platform, shader, ...otherEmulator } = emulator
  const next: DeviceSettings = {
    ...settings,
    core: { ...settings.core },
    platformShaders: { ...settings.platformShaders },
  }
  let changed = false
  for (const [name, options] of Object.entries(core ?? {}) as [CoreName, Record<string, string> | undefined][]) {
    next.core[name] = { ...next.core[name], ...options }
    changed = true
  }
  if (shader !== undefined) {
    next.shader = shader ?? undefined
    changed = true
  }
  const otherPlatform: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(platform ?? {}) as [PlatformName, Record<string, unknown> | undefined][]) {
    const { shader: platformShader, ...rest } = value ?? {}
    if (typeof platformShader === 'string') {
      next.platformShaders[name] = platformShader
      changed = true
    }
    if (Object.keys(rest).length > 0) {
      otherPlatform[name] = rest
    }
  }
  if (changed) {
    save(next, { quiet })
  }
  const rest = { ...otherEmulator, ...(Object.keys(otherPlatform).length > 0 ? { platform: otherPlatform } : {}) }
  const { emulator: _left, ...otherTop } = change
  const remaining = { ...otherTop, ...(Object.keys(rest).length > 0 ? { emulator: rest } : {}) }
  return Object.keys(remaining).length > 0 ? remaining : undefined
}

/** Sets some of `core`'s options on this device; one given as undefined goes back to the app's default */
export function setDeviceCoreOptions(core: CoreName, options: Record<string, string | undefined>) {
  const own = { ...settings.core[core] }
  for (const [name, value] of Object.entries(options)) {
    if (value === undefined) {
      delete own[name]
    } else {
      own[name] = value
    }
  }
  save({ ...settings, core: { ...settings.core, [core]: own } })
}

/** Sets `platform`'s shader on this device: '' for none, undefined for the account's own */
export function setDevicePlatformShader(platform: PlatformName, shader: string | undefined) {
  const { [platform]: _dropped, ...others } = settings.platformShaders
  save({ ...settings, platformShaders: shader === undefined ? others : { ...others, [platform]: shader } })
}

/** Puts `core`'s options on this device back to the app's defaults */
export function resetDeviceCoreOptions(core: CoreName) {
  const { [core]: _dropped, ...others } = settings.core
  save({ ...settings, core: others })
}

/** Puts every emulator's options and every shader on this device back to the app's defaults */
export function resetDeviceSettings() {
  save(empty)
}

/** Tells whoever shows the settings about changes saved quietly, as the game they were saved in is left */
export function announceDeviceSettings() {
  for (const listener of listeners) {
    listener()
  }
}
