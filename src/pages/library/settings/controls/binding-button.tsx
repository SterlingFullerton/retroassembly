import { clsx } from 'clsx'
import type { ReactNode } from 'react'

/**
 * The key or controller button a row is on. Pressing it has the row wait for another; until then it's a button like any
 * other, so the arrows and a controller can pass over it
 */
export function BindingButton({
  children,
  held = false,
  label,
  listening,
  onPick,
  value,
}: Readonly<{
  /** A picture in place of `value` */
  children?: ReactNode
  /** Lit, while the controller's button is held */
  held?: boolean
  /** What the row is for, for a screen reader */
  label: string
  listening: boolean
  onPick: () => void
  value: string
}>) {
  return (
    <button
      aria-label={`${label}: ${value || '–'}`}
      aria-pressed={listening}
      className={clsx(
        'grid h-8 w-28 shrink-0 cursor-pointer place-items-center rounded-md border px-2 text-sm font-semibold transition-colors max-[360px]:w-24',
        held ? 'border-(--accent-9) bg-(--accent-9) text-white' : 'border-(--gray-7) bg-(--color-surface)',
        { 'outline-2 outline-offset-1 outline-(--accent-9)': listening },
      )}
      data-binding=''
      onClick={onPick}
      type='button'
    >
      {listening ? '…' : (children ?? (value || <span className='text-(--gray-9)'>–</span>))}
    </button>
  )
}
