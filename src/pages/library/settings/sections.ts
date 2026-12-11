import { generatePath, useLocation, useParams } from 'react-router'
import { usePermissions } from '#@/pages/library/hooks/use-permissions.ts'
import { routes } from '#@/pages/routes.ts'

export type SettingsSectionName = 'account' | 'appearance' | 'consoles' | 'controls' | 'playing' | 'saves' | 'server'

interface SettingsSection {
  /** Only admins have it */
  adminOnly?: boolean
  iconClass: string
  /** The message that names it */
  label: string
  name: SettingsSectionName
}

const sections: SettingsSection[] = [
  { iconClass: 'icon-[mdi--palette]', label: 'settings.appearance', name: 'appearance' },
  { iconClass: 'icon-[mdi--controller]', label: 'settings.controls', name: 'controls' },
  { iconClass: 'icon-[mdi--play-circle]', label: 'settings.playing', name: 'playing' },
  { iconClass: 'icon-[mdi--gamepad-classic]', label: 'nav.consoles', name: 'consoles' },
  { iconClass: 'icon-[mdi--content-save]', label: 'settings.saves', name: 'saves' },
  { iconClass: 'icon-[mdi--account]', label: 'common.account', name: 'account' },
  // Everyone's accounts
  { adminOnly: true, iconClass: 'icon-[mdi--account-multiple]', label: 'common.accounts', name: 'server' },
]

/** A section's address, or that of a console's own settings */
export function getSettingsPath(section?: SettingsSectionName, console?: string) {
  if (section === 'consoles' && console) {
    return generatePath(routes.librarySettingsConsole, { console })
  }
  return section ? generatePath(routes.librarySettingsSection, { section }) : routes.librarySettings
}

/**
 * The settings' sections the user has, and the one open. With none in the address the first is shown on a computer,
 * and the list of them on a phone (`current` is then undefined)
 */
export function useSettingsSections() {
  const { isAdmin } = usePermissions()
  const { section } = useParams()
  const shown = sections.filter(({ adminOnly }) => isAdmin || !adminOnly)
  const current = shown.find(({ name }) => name === section)
  return { current, sections: shown, shown: current ?? shown[0] }
}

/**
 * Where Settings was opened from, which its way back returns to: kept as the sections are moved between. `direct` says
 * this page was opened straight from there (a console's settings from its page, say), so its own back arrow returns
 * there too
 */
export function useSettingsOrigin() {
  const { pathname, search, state } = useLocation()
  const { direct, from } = (state ?? {}) as { direct?: unknown; from?: unknown }
  const origin = typeof from === 'string' && from.startsWith('/library') ? from : routes.libraryHome
  const inSettings = pathname.startsWith(routes.librarySettings)
  /** The state for a link into, or within, the settings */
  const linkState = inSettings ? { from: origin } : { direct: true, from: `${pathname}${search}` }
  return { direct: direct === true && inSettings, linkState, origin }
}
