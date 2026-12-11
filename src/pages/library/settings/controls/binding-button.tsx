import { clsx } from 'clsx'
import type { ReactNode } from 'react'
import { LevelFill } from './level-fill.tsx'

/**
 * The key or controller button a row is on. Pressing it has the row wait for another; until then it's a button like any
 * other, so the arrows and a controller can pass over it
 */
export function BindingButton({
  children,
  className = 'h-8 w-28 text-sm max-[360px]:w-24',
  level = 0,
  label,
  listening,
  onPick,
  percent = true,
  value,
}: Readonly<{
  /** A picture in place of `value` */
  children?: ReactNode
  /** Its size, where it isn't a row's */
  className?: string
  /** How far the controller's button is pressed, from 0 to 1: the box fills by that much, and is lit when held down */
  level?: number
  /** What the row is for, for a screen reader */
  label: string
  listening: boolean
  onPick: () => void
  /** Whether a button pressed part way says how far, where there's room */
  percent?: boolean
  value: string
}>) {
  return (
    <button
      aria-label={`${label}: ${value || '–'}`}
      aria-pressed={listening}
      className={clsx(
        'relative grid shrink-0 cursor-pointer place-items-center overflow-hidden rounded-md border px-1 font-semibold transition-colors',
        className,
        level > 0 ? 'border-(--accent-9)' : 'border-(--gray-7)',
        level >= 1 ? 'text-white' : undefined,
        'bg-(--color-surface)',
        { 'outline-2 outline-offset-1 outline-(--accent-9)': listening },
      )}
      data-binding=''
      title={label}
      onClick={onPick}
      type='button'
    >
      <LevelFill level={level} />
      <span className='relative flex items-center gap-1.5'>
        {listening ? '…' : (children ?? (value || <span className='text-(--gray-9)'>–</span>))}
        {percent && level > 0 && level < 1 ? (
          <span className='text-xs tabular-nums'>{Math.round(level * 100)}%</span>
        ) : null}
      </span>
    </button>
  )
}
