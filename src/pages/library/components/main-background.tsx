import type { HTMLAttributes } from 'react'
import { twMerge } from 'tailwind-merge'

export function MainBackground({
  alt,
  src,
  ...props
}: { alt?: string; src?: string } & HTMLAttributes<HTMLDivElement>) {
  return src ? (
    <div
      className={twMerge(
        'absolute top-0 aspect-square w-full px-12 lg:fixed lg:right-0 lg:h-full lg:w-auto',
        props.className,
      )}
    >
      <img alt={alt || ''} className='absolute size-full object-cover object-center' loading='lazy' src={src} />
      {/* A pixel taller than the picture: where its bottom edge falls between screen pixels it showed as a thin line */}
      <div className='*:absolute *:top-0 *:h-[calc(100%+1px)] *:w-full *:from-(--color-background)/30 *:to-(--color-background)'>
        <div className='bg-linear-to-l' />
        <div className='bg-linear-to-b to-90%' />
      </div>
    </div>
  ) : null
}
