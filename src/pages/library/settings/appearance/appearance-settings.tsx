import { SettingsSections } from '../settings-sections.tsx'
import { AccessibilitySettings } from './accessibility-settings.tsx'
import { GameEntrySettings } from './game-entry-settings.tsx'
import { LanguageSettings } from './language-settings.tsx'
import { ThemeSettings } from './theme-settings.tsx'

/** How the library looks: its covers and titles, its language and its colours */
export function AppearanceSettings() {
  return (
    <SettingsSections>
      <GameEntrySettings />
      <LanguageSettings />
      <ThemeSettings />
      <AccessibilitySettings />
    </SettingsSections>
  )
}
