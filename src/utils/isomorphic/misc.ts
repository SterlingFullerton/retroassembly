import { isNil, trim } from 'es-toolkit'
import { DateTime } from 'luxon'
import type { CSSProperties } from 'react'
import sparkMd5 from 'spark-md5'
import { metadata } from '#@/constants/metadata.ts'
import type { ResolvedPreference } from '#@/constants/preference.ts'

export function restoreTitleForSorting(title: string) {
  const match = /^(?<mainTitle>.*),\s*(?<article>A|An|The)(?<additionalInfo>\s*(?:\S.*)?)$/u.exec(title)
  if (match?.groups) {
    const { additionalInfo, article, mainTitle } = match.groups
    return `${article} ${mainTitle}${additionalInfo}`
  }
  return title
}

/** Whether a time of day is written by the clock of 12 hours: as set ('12' or '24'), or as `language` writes it */
export function usesTwelveHours(timeFormat: string | undefined, language: string) {
  if (timeFormat === '12' || timeFormat === '24') {
    return timeFormat === '12'
  }
  try {
    const { hourCycle } = new Intl.DateTimeFormat(language, { hour: 'numeric' }).resolvedOptions()
    return hourCycle === 'h11' || hourCycle === 'h12'
  } catch {
    return true
  }
}

export function humanizeDate(date: string, dateFormat: string, twelveHours = false) {
  const dateTime = DateTime.fromJSDate(new Date(date))
  const now = DateTime.now()
  const time = twelveHours ? 'h:mm a' : 'HH:mm'
  if (dateTime.hasSame(now, 'year')) {
    const shortFormat = trim(dateFormat.replace('yyyy', ''), ['-', '/', '.'])
    return dateTime.toFormat(`${shortFormat} ${time}`)
  }
  return dateTime.toFormat(`${dateFormat} ${time}`)
}

export function encodeRFC3986URIComponent(str: string) {
  return encodeURIComponent(str).replaceAll(/[!'()*]/gu, (c) => `%${c.codePointAt(0)?.toString(16).toUpperCase()}`)
}

export async function getFileMd5(file: Blob) {
  const buffer = await file.arrayBuffer()
  return sparkMd5.ArrayBuffer.hash(buffer)
}

/** A colour as #rrggbb with its saturation scaled to `percent` of what it was, as the page's own colours are (--primary) */
export function desaturate(hex: string, percent: number) {
  const match = /^#(?<red>[\da-f]{2})(?<green>[\da-f]{2})(?<blue>[\da-f]{2})$/iu.exec(hex)
  if (!match?.groups || !(percent >= 0 && percent < 100)) {
    return hex
  }
  const [red, green, blue] = [match.groups.red, match.groups.green, match.groups.blue].map(
    (part) => Number.parseInt(part, 16) / 255,
  )
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const lightness = (max + min) / 2
  const spread = max - min
  if (spread === 0) {
    return hex
  }
  const saturation = spread / (1 - Math.abs(2 * lightness - 1))
  let hue: number
  if (max === red) {
    hue = ((green - blue) / spread) % 6
  } else if (max === green) {
    hue = (blue - red) / spread + 2
  } else {
    hue = (red - green) / spread + 4
  }
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation * (percent / 100)
  const second = chroma * (1 - Math.abs((((hue % 6) + 6) % 2) - 1))
  const sector = Math.floor(((hue % 6) + 6) % 6)
  const mixes = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second],
  ]
  const base = lightness - chroma / 2
  return `#${mixes[sector]
    .map((part) =>
      Math.round((part + base) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/**
 * The colour a phone paints its own strips with, above and below the page (by the clock, and at the bottom): the app's
 * colour, with the saturation the player set, as the page beside them has it
 */
export function getThemeColor(preference?: ResolvedPreference) {
  const saturation = preference?.ui?.saturation
  return isNil(saturation) ? metadata.themeColor : desaturate(metadata.themeColor, saturation)
}

export function getGlobalCSSVars(preference?: ResolvedPreference) {
  const uiPreference = preference?.ui
  return {
    '--brand': metadata.themeColor,
    '--game-saturate': uiPreference?.saturationApplyToGame === true ? `${uiPreference.saturation}%` : '100%',
    '--img-saturate': uiPreference?.saturationApplyToImages === true ? `${uiPreference.saturation}%` : '100%',
    '--saturate': isNil(uiPreference?.saturation) ? '100%' : `${uiPreference.saturation}%`,
  } as CSSProperties
}
