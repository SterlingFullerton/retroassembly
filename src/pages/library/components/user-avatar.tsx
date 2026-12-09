import { clsx } from 'clsx'
import { useState } from 'react'
import { getFileUrl } from '#@/pages/library/utils/file.ts'

/**
 * An account's profile picture, or the first letter of its name when it has none or the picture won't load. The
 * circle's size and colors are the caller's (className); the picture fills it. Decorative: the name is beside it
 */
export function UserAvatar({
  className,
  fileId,
  name,
}: Readonly<{ className?: string; fileId?: null | string; name: string }>) {
  const [failed, setFailed] = useState<string>()
  const picture = fileId && failed !== fileId ? fileId : undefined
  return (
    <span
      aria-hidden
      className={clsx(
        'grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold uppercase',
        className,
      )}
    >
      {picture ? (
        <img
          alt=''
          className='size-full object-cover'
          decoding='async'
          draggable={false}
          onError={() => setFailed(picture)}
          src={getFileUrl(picture)}
        />
      ) : (
        name.trim().charAt(0) || <span className='icon-[mdi--account]' />
      )}
    </span>
  )
}
