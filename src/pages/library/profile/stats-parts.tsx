import { Skeleton, Text } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { sumBy } from 'es-toolkit'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { generatePath, Link } from 'react-router'
import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import type { PlayedGame, PlayedGroup } from '#@/api/types.ts'
import { platformMap, type PlatformName } from '#@/constants/platform.ts'
import { useRomCover } from '#@/pages/library/hooks/use-rom-cover.ts'
import { routes } from '#@/pages/routes.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'

/** An account's stats: `current` for the signed-in user's own */
export function useAccountStats(userId: string) {
  return useSWR({ endpoint: `users/${userId}/stats`, method: 'get' }, () =>
    parseResponse(client.users[':id'].stats.$get({ param: { id: userId } })),
  )
}

/** Time played, as minutes under an hour and hours after, in the reader's language */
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

export function StatsHeading({ children, icon }: Readonly<{ children: ReactNode; icon: string }>) {
  return (
    <Text as='div' className='mb-2 flex items-center gap-2' size='3' weight='bold'>
      <span className={icon} />
      {children}
    </Text>
  )
}

/** A total, and what it's of; a skeleton while it loads */
export function Total({ className, label, value }: Readonly<{ className?: string; label: string; value?: string }>) {
  return (
    <div className={clsx('flex flex-col gap-0.5 rounded-(--radius-3) border border-(--gray-5) px-3 py-2', className)}>
      <Skeleton loading={value === undefined}>
        <span className='truncate text-xl font-semibold tabular-nums'>{value ?? '0'}</span>
      </Skeleton>
      <span className='text-xs text-(--gray-11)'>{label}</span>
    </div>
  )
}

/** A game in a list: its cover and name, which open it, its console, and on the right `detail` */
export function GameRow({ detail, game }: Readonly<{ detail: string; game: PlayedGame }>) {
  const { t } = useTranslation()
  const { data: cover } = useRomCover(game.rom)
  const { rom } = game
  return (
    <li>
      <Link
        className='flex items-center gap-3 rounded-(--radius-2) p-1.5 hover:bg-(--gray-a3)'
        to={generatePath(routes.libraryPlatformRom, { fileName: rom.fileName, platform: rom.platform })}
      >
        {cover?.src ? (
          <img alt='' className='size-10 shrink-0 rounded-(--radius-2) object-cover' loading='lazy' src={cover.src} />
        ) : (
          <span className='size-10 shrink-0 rounded-(--radius-2) bg-(--gray-4)' />
        )}
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-sm font-medium'>{getRomGoodcodes(rom).rom}</span>
          <span className='block truncate text-xs text-(--gray-11)'>{consoleName(rom.platform, t)}</span>
        </span>
        <span className='shrink-0 text-xs text-(--gray-11) tabular-nums'>{detail}</span>
      </Link>
    </li>
  )
}

/**
 * Consoles or genres, most played first, each with a bar for its share; `limit` keeps that many. By time once there's
 * an hour of it, as time is only counted from when that began; by plays until then
 */
export function Groups({
  groups,
  limit,
  name,
}: Readonly<{ groups: PlayedGroup[]; limit?: number; name: (group: PlayedGroup) => string }>) {
  const { i18n, t } = useTranslation()
  const byTime = sumBy(groups, ({ seconds }) => seconds) >= 3600
  function measure(group: PlayedGroup) {
    return byTime ? group.seconds : group.launches
  }
  const ranked = groups.toSorted((a, b) => measure(b) - measure(a)).slice(0, limit)
  const top = Math.max(1, ...ranked.map((group) => measure(group)))
  return (
    <ul className='flex flex-col gap-2'>
      {ranked.map((group) => (
        <li className='flex flex-col gap-1' key={group.name}>
          <span className='flex items-baseline justify-between gap-3 text-sm'>
            <span className='truncate'>{name(group)}</span>
            <span className='shrink-0 text-xs text-(--gray-11) tabular-nums'>
              {byTime
                ? formatPlaytime(group.seconds, i18n.language)
                : t('accountStats.plays', { count: group.launches })}
            </span>
          </span>
          <span className='h-1.5 overflow-hidden rounded-full bg-(--gray-a3)'>
            <span
              className='block h-full rounded-full bg-(--accent-9)'
              style={{ width: `${(measure(group) / top) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  )
}
