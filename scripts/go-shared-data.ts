// Writes what the Go server needs to know from the app's own TypeScript definitions to server/internal/shared, where it
// is built into the Go server. Run it after changing the consoles or emulators:
//   node scripts/go-shared-data.ts
// tests/unit/go-shared-data.test.ts fails when the file is out of date
import { spawnSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getCompanyLogoUrls } from '#@/consoles/artwork.ts'
import { shadersRepository } from '#@/consoles/assets.ts'
import { emulators } from '#@/consoles/emulators.ts'
import { consoles } from '#@/consoles/registry.ts'
import { shaders } from '#@/consoles/shaders.ts'
import type { ConsoleDefinition, EmulatorDefinition } from '#@/consoles/types.ts'
import { minPasswordLength, usernameRule } from '#@/constants/auth.ts'
import { coreOptionsMap } from '#@/constants/core-options/index.ts'
import { platforms } from '#@/constants/platform.ts'
import { defaultPreference } from '#@/constants/preference.ts'
import { locales } from '#@/locales/locales.ts'
import { repositoryVersions } from '#@/utils/isomorphic/cdn.ts'
import { getLinkedThreadedConsoles } from '#@/utils/isomorphic/cross-origin-isolation.ts'
import { getShaderUrls, plainShaderUrl } from '#@/utils/isomorphic/emulator-files.ts'
import { fonts, getFontUrl } from '#@/utils/isomorphic/fonts.ts'
import { dateFormatMap, defaultLanguage } from '#@/utils/isomorphic/i18n.ts'
import { maxSearchLength } from '#@/utils/isomorphic/search.ts'
import { gameInfoPlatforms } from './game-info/platforms.ts'

// The messages the server writes itself: its errors, the titles of pages, and why logging in with OIDC failed
const serverMessages = new Set([
  'auth.login',
  'common.games',
  'error.exceedMaxRomCount',
  'error.sharedLibraryReadOnly',
  'nav.consoles',
  'nav.favorites',
  'nav.history',
  ...platforms.map(({ displayNameI18nKey }) => displayNameI18nKey),
])

function isServerMessage(key: string) {
  return serverMessages.has(key) || key.startsWith('auth.oidc_')
}

/**
 * The files the CDN cache's prefetch downloads for a category that doesn't depend on the library: the shaders, or the
 * fonts and companies' logos
 */
function getFixedPrefetchUrls(category: 'assets' | 'shaders') {
  const urls = new Set<string>()
  if (category === 'shaders') {
    urls.add(plainShaderUrl)
    for (const { id, thumbnail } of shaders) {
      for (const url of [...getShaderUrls(id), thumbnail]) {
        urls.add(url)
      }
    }
  }
  if (category === 'assets') {
    for (const { path } of fonts) {
      urls.add(getFontUrl(path))
    }
    for (const url of getCompanyLogoUrls()) {
      urls.add(url)
    }
  }
  // Only files from the CDNs: the app serves its own (the shader previews) itself, and the empty "disabled" shader has none
  return [...urls].filter((url) => url.startsWith('https://'))
}

// What the CDN cache needs: which files it may fetch (src/utils/server/cdn-cache.ts), the files the prefetch downloads
// whatever the library holds (src/utils/server/cdn-prefetch.ts), and where libretro keeps each console's art
function getCDNData() {
  // The prefetch's files by their own addresses, as they are with the cache off
  const names = ['CDN_CACHE', 'RETROASSEMBLY_RUN_TIME_CDN_CACHE']
  const settings = names.map((name) => process.env[name])
  for (const name of names) {
    process.env[name] = 'false'
  }
  try {
    return {
      fontPaths: fonts.map(({ path }) => `/${path}`),
      libretroNames: Object.fromEntries(platforms.map(({ libretroName, name }) => [name, libretroName ?? ''])),
      pinnedRepositories: { ...repositoryVersions, [shadersRepository.repository]: shadersRepository.version },
      prefetch: { assets: getFixedPrefetchUrls('assets'), shaders: getFixedPrefetchUrls('shaders') },
    }
  } finally {
    for (const [index, name] of names.entries()) {
      const setting = settings[index]
      if (setting === undefined) {
        Reflect.deleteProperty(process.env, name)
      } else {
        process.env[name] = setting
      }
    }
  }
}

/**
 * The settings a player may give each emulator, and the values each may have, for the games the server runs: every
 * setting the app shows for an emulator, and for one it shows none for, its settings a player starts with, at those
 * values only
 */
function getCoreOptions() {
  const options: Record<string, Record<string, string[]>> = {}
  for (const [core, list] of Object.entries(coreOptionsMap)) {
    options[core] = Object.fromEntries(list.map(({ name, options: values }) => [name, values]))
  }
  for (const [core, settings] of Object.entries(defaultPreference.emulator.core)) {
    options[core] ??= Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, [value]]))
  }
  return options
}

export const goSharedDataPath = path.join('server', 'internal', 'shared', 'shared.json')

export function getGoSharedData() {
  // The consoles whose game pages are sent with cross-origin isolation headers, as needsCrossOriginIsolation decides
  const threadedConsoles = Object.entries(consoles)
    .filter(([, { cores }]) =>
      cores.some((core) => (emulators[core] as EmulatorDefinition | undefined)?.launch?.threads),
    )
    .map(([name]) => name)
    .toSorted()
  return {
    // What a new account's name and password may be (src/constants/auth.ts)
    auth: { minPasswordLength, username: usernameRule },
    cdn: getCDNData(),
    // The settings a player may give each emulator, for the games the server runs (src/constants/core-options)
    coreOptions: getCoreOptions(),
    // Every emulator the app runs in the browser (src/consoles/emulators.ts), whose saves a player may upload
    cores: Object.keys(emulators).toSorted(),
    // Each language's date format, for reading dates typed in it (src/utils/isomorphic/i18n.ts)
    dateFormats: dateFormatMap,
    defaultLanguage,
    // The settings a user starts with, before their own (src/constants/preference.ts)
    defaultPreference,
    // The file extensions each console's games may have, for checking uploads
    fileExtensions: Object.fromEntries(platforms.map(({ fileExtensions, name }) => [name, fileExtensions])),
    // Each console's names in the game info database (src/utils/server/game-info/platforms.ts)
    gameInfoPlatforms,
    // The languages, in order, with the messages the server writes in each (src/locales)
    languages: locales.map(({ code, translation }) => ({
      code,
      messages: Object.fromEntries(Object.entries(translation).filter(([key]) => isServerMessage(key))),
    })),
    // The consoles whose pages are sent cross-origin isolated too, where linked games are offered
    linkedThreadedConsoles: getLinkedThreadedConsoles(),
    // The consoles whose games come on several discs, which are grouped into one game (src/utils/server/disc-groups.ts)
    multiDiscConsoles: Object.entries(consoles as Record<string, ConsoleDefinition>)
      .filter(([, { multiDisc }]) => multiDisc)
      .map(([name]) => name)
      .toSorted(),
    // The key of each console's name in the translations, for page titles
    platformNames: Object.fromEntries(platforms.map(({ displayNameI18nKey, name }) => [name, displayNameI18nKey])),
    // How many controllers each console takes, as many as play a game together (src/consoles)
    platformPlayers: Object.fromEntries(
      Object.entries(consoles as Record<string, ConsoleDefinition>).map(([name, { players }]) => [name, players]),
    ),
    // Every console, in the app's usual order (src/constants/platform.ts)
    platforms: platforms.map(({ name }) => name),
    // The longest search, in UTF-16 code units (src/utils/isomorphic/search.ts)
    searchLength: maxSearchLength,
    threadedConsoles,
  }
}

export function formatGoSharedData() {
  return `${JSON.stringify(getGoSharedData(), null, 2)}\n`
}

if (import.meta.main) {
  await writeFile(goSharedDataPath, formatGoSharedData())
  // The repo’s formatter collapses short arrays and objects onto single lines; formatting what was just written keeps
  // the committed file in the shape vp check expects, so regenerating it doesn’t churn all of it at once
  const vp = fileURLToPath(new URL('../node_modules/vite-plus/bin/vp', import.meta.url))
  const formatted = spawnSync(process.execPath, [vp, 'fmt', goSharedDataPath], { stdio: 'inherit' })
  if (formatted.status !== 0) {
    console.error(`Formatting ${goSharedDataPath} failed; run vp check --fix by hand`)
    process.exit(1)
  }
  console.info(`Wrote ${goSharedDataPath}`)
}
