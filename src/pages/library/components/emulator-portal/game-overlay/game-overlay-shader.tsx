import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { PlatformName } from '#@/constants/platform.ts'
import { defaultPreference, type Preference } from '#@/constants/preference.ts'
import { isStarted } from '#@/emulator/adapter.ts'
import { isLinked, subscribeLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import { deferShader } from '#@/pages/library/components/emulator-portal/deferred-shaders.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { getLaunchedShader, showLook } from '#@/pages/library/components/emulator-portal/live-shader.ts'
import { saveDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { useSharing } from '#@/pages/library/hooks/use-play-together.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { ShaderPicker } from './shader-picker.tsx'

// Switching shaders live in the pause menu

// The look each running emulator shows, once changed here: the menu is made afresh each time it opens, and the settings
// in the page still say the one the game started with
const shownLooks = new WeakMap<object, { id: string; inherited: boolean }>()

/** The shader last picked in the pause menu for the game `emulator` runs, if one was: its id, or '' for off */
export function getShownShader(emulator: object) {
  return shownLooks.get(emulator)?.id
}

/**
 * The shader the game `emulator` runs shows: the one last picked in the pause menu, else the console's own in `preference`,
 * else the one for all consoles. '' for none
 */
export function getGameShader(emulator: object, preference: Preference, platform: string) {
  const picked = getShownShader(emulator)
  if (picked !== undefined) {
    return picked
  }
  const launched = getLaunchedShader(emulator)
  if (launched !== undefined) {
    return launched
  }
  const own = preference.emulator.platform[platform as PlatformName]?.shader
  return own === 'inherit' || own === undefined ? preference.emulator.shader || '' : own || ''
}

/**
 * The shader of the game on this device, on the pause menu's settings page. It changes on the paused game at once. The
 * one picked is kept for the console; Reset has the console use the shader for all consoles again
 */
export function GameOverlayShader() {
  const { t } = useTranslation()
  const { emulator } = useSession()
  const rom = useRom()
  const { preference } = usePreference()
  // Off while anyone's joined (see ClearPictureForGuests), and kept as it is until they've gone
  const sharing = useSharing()
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  const clearForGuests = sharing.stage === 'sharing' && sharing.guests.length > 0 && !linked
  const hostScreen =
    (preference.emulator.playTogether ?? defaultPreference.emulator.playTogether).hostScreen ?? 'shader'
  const platform = rom?.platform
  const own = preference.emulator.platform[platform]?.shader
  const forAll = preference.emulator.shader || ''
  // What was changed here last, else the settings the game started with
  const changed = emulator ? shownLooks.get(emulator) : undefined
  const startsInherited = changed ? changed.inherited : own === 'inherit' || own === undefined
  let startId = startsInherited ? forAll : own || ''
  if (changed) {
    startId = changed.id
  }

  async function apply(id: string, inherit: boolean) {
    // Only a game that's started can change its shader; anything else is said, not passed over
    if (!emulator || !isStarted(emulator.getStatus())) {
      throw new Error('The game has not started')
    }
    await showLook(emulator, id)
    shownLooks.set(emulator, { id, inherited: inherit })
    const saved = inherit ? 'inherit' : id
    // Kept on this device at once, but quietly: the settings in the page are what the running game was started with,
    // and changing them would have the page prepare a fresh emulator in its place, leaving the menu's buttons on one
    // that isn't running. Leaving the game puts it in them (see deferred-shaders.ts)
    saveDeviceSettings({ emulator: { platform: { [platform]: { shader: saved } } } }, { quiet: true })
    deferShader(platform, saved)
  }

  let locked: string | undefined
  if (clearForGuests) {
    locked =
      hostScreen === 'shader' ? t('playTogether.shaderLockedWhileJoined') : t('playTogether.shaderOffWhileJoined')
  }

  return (
    <ShaderPicker apply={apply} forAll={forAll} locked={locked} startId={startId} startInherited={startsInherited} />
  )
}
