import type { ReactNode } from 'react'

/**
 * A section's settings, one under another with a line between. On a wide screen they're in two columns, so a setting's
 * switch or menu isn't a screen's width from its name; each column stacks its own, without gaps, and the arrows go
 * down one column and on to the top of the next
 */
export function SettingsSections({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div
      className='flex flex-col divide-y divide-(--gray-a4) *:py-5 *:first:pt-0 *:last:pb-0 2xl:block 2xl:columns-2 2xl:gap-x-16 2xl:divide-y-0 2xl:*:mb-5 2xl:*:break-inside-avoid 2xl:*:border-b 2xl:*:border-(--gray-a4) 2xl:*:pt-0 2xl:*:pb-5 2xl:*:last:pb-5'
      data-sn-columns=''
    >
      {children}
    </div>
  )
}
