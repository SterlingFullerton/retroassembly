import { platformMap, type PlatformName } from '#@/constants/platform.ts'

/** Time played, as minutes under an hour and hours after, in the reader’s language */
export function formatPlaytime(seconds: number, language: string) {
  if (seconds < 3600) {
    return new Intl.NumberFormat(language, { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(
      Math.floor(seconds / 60),
    )
  }
  return new Intl.NumberFormat(language, {
    maximumFractionDigits: 1,
    style: 'unit',
    unit: 'hour',
    unitDisplay: 'short',
  }).format(seconds / 3600)
}

export function consoleName(platform: string, t: (key: string) => string) {
  const known = platformMap[platform as PlatformName]
  return known ? t(known.displayNameI18nKey) : platform
}
