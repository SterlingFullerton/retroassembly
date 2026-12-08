import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { getPlatformShortName } from '#@/constants/platform-short-names.ts'
import { platformMap } from '#@/constants/platform.ts'
import { getPlatformIcon } from '#@/utils/client/library.ts'
import { usePlatform } from '../../hooks/use-platform.ts'

/**
 * The console on a game entry's console line, by its short name where it has one; not on that console's own page. With
 * `iconOnly`, where a row's own label takes the room, only its icon, with the name on hover. Without `nameWhenNarrow`,
 * the name goes the same way on a narrow card (the line is a size container), where labels need the room
 */
export function GamePlatform({
  iconOnly = false,
  nameWhenNarrow = true,
  platform,
}: Readonly<{ iconOnly?: boolean; nameWhenNarrow?: boolean; platform: string }>) {
  const { t } = useTranslation()
  const currentPlatform = usePlatform()

  if (currentPlatform) {
    return
  }

  const name = t(platformMap[platform].displayNameI18nKey)
  const shortName = getPlatformShortName(platform)
  // A short name (N64, PS) is never cut; a full name can be
  return (
    <span className={clsx('flex items-center gap-1.5', shortName ? 'shrink-0' : 'min-w-0')} title={name}>
      <img
        alt={iconOnly ? name : ''}
        className='size-3.5 shrink-0 object-contain'
        loading='lazy'
        src={getPlatformIcon(platform)}
      />
      {iconOnly ? null : (
        <span className={clsx('truncate', { '@max-[12rem]:hidden': !nameWhenNarrow })}>{shortName ?? name}</span>
      )}
    </span>
  )
}
