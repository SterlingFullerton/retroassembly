import { clsx } from 'clsx'
import { useAtom } from 'jotai'
import { useEffect } from 'react'
import { noticeAtom } from '#@/pages/atoms.ts'
import { RadixThemePortal } from '#@/pages/components/radix-theme-portal.tsx'

const shownFor = 5000
// Long enough to reach its button
const shownWithActionFor = 8000

/**
 * The message about something that just failed (a favorite, a delete, an upload): a line at the bottom of the screen,
 * or at the top when it's said over a game being played, whose buttons are at the bottom; over any dialog and the pause
 * menu, gone after a few seconds
 */
export function Notice() {
  const [notice, setNotice] = useAtom(noticeAtom)

  useEffect(() => {
    if (!notice) {
      return
    }
    const timer = setTimeout(() => setNotice(undefined), notice.action ? shownWithActionFor : shownFor)
    return () => clearTimeout(timer)
  }, [notice, setNotice])

  if (!notice) {
    return
  }

  return (
    <RadixThemePortal>
      <div
        className={clsx(
          'pointer-events-none fixed inset-x-4 z-50 flex justify-center',
          notice.at === 'top'
            ? 'top-[calc(1rem+env(safe-area-inset-top))]'
            : 'bottom-[calc(5rem+env(safe-area-inset-bottom))]',
        )}
      >
        <p
          className='flex max-w-md items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm text-white shadow-lg ring-1 ring-white/15'
          key={notice.id}
          role={notice.tone === 'info' ? 'status' : 'alert'}
        >
          {notice.tone === 'info' ? (
            <span className='icon-[mdi--information-outline] size-5 shrink-0 text-white/70' />
          ) : (
            <span className='icon-[mdi--alert-circle-outline] size-5 shrink-0 text-red-400' />
          )}
          <span className='min-w-0 flex-1'>{notice.message}</span>
          {notice.action ? (
            <button
              className='pointer-events-auto shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-(--accent-9) hover:bg-white/10'
              onClick={() => {
                setNotice(undefined)
                notice.action?.run()
              }}
              type='button'
            >
              {notice.action.label}
            </button>
          ) : null}
        </p>
      </div>
    </RadixThemePortal>
  )
}
