import { Button } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { type FocusEvent, type ReactNode, useLayoutEffect, useRef } from 'react'
import scrollIntoView from 'smooth-scroll-into-view-if-needed'
import { NavigatableLink } from '../../navigatable-link.tsx'

async function handleFocus(event: FocusEvent<HTMLAnchorElement>) {
  await scrollIntoView(event.currentTarget, {
    behavior: 'smooth',
    block: 'nearest',
    scrollMode: 'if-needed',
    skipOverflowHiddenElements: true,
  })
}

interface SidebarLinkProps {
  active: boolean
  children: ReactNode
  /** What the link carries to its page (see useSettingsOrigin) */
  state?: unknown
  title: string
  to: string
}

export function SidebarLink({ active, children, state, title, to }: Readonly<SidebarLinkProps>) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (active && ref.current) {
      scrollIntoView(ref.current, { behavior: 'instant', scrollMode: 'if-needed' })
    }
  }, [active])

  return (
    <div className='max-w-full flex-1' ref={ref}>
      <Button asChild size='2' variant='ghost'>
        <NavigatableLink
          className={clsx('sidebar-link', 'group m-0! flex! h-auto! rounded-lg! py-2.5!', {
            active,
            'bg-black/50! font-semibold! text-white!': active,
            'text-white! hover:bg-white/10!': !active,
          })}
          data-sn-focus-style={JSON.stringify({
            backgroundColor: 'rgba(0, 0, 0, 0.2)',
          })}
          onFocus={handleFocus}
          state={state}
          title={title}
          to={to}
        >
          {({ isPending }) => (
            <div className='flex h-auto w-full items-center justify-start gap-2'>
              {children}
              {isPending ? <span className='icon-[svg-spinners--180-ring] ml-1 hidden group-focus:inline' /> : null}
            </div>
          )}
        </NavigatableLink>
      </Button>
    </div>
  )
}
