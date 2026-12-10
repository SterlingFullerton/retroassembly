import { SettingsSections } from '../settings-sections.tsx'
import { AutosaveSettings } from './autosave-settings.tsx'
import { DeviceResetSettings } from './device-reset-settings.tsx'
import { DeviceStorageSettings } from './device-storage-settings.tsx'
import { PauseOnLeaveSettings } from './pause-on-leave-settings.tsx'
import { PerfOverlaySettings } from './perf-overlay-settings.tsx'
import { PlayTogetherSettings } from './play-together-settings.tsx'
import { ShaderSettings } from './shader-settings.tsx'

/** What holds for every console while a game runs: saving as it's played, pausing when it's left, the shader, the performance overlay, and the games kept on this device */
export function PlayingSettings() {
  return (
    <SettingsSections>
      <AutosaveSettings />
      <PauseOnLeaveSettings />
      <ShaderSettings />
      <PerfOverlaySettings />
      <DeviceResetSettings />
      <PlayTogetherSettings />
      <DeviceStorageSettings />
    </SettingsSections>
  )
}
