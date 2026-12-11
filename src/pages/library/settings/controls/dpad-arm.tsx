import { clsx } from 'clsx'

export type DpadDirection = 'down' | 'left' | 'right' | 'up'

// Each arm on its own sheet, 44 by 52 upright or 52 by 44 on its side, its point towards the middle of the D-pad
const arms: Record<DpadDirection, { path: string; viewBox: string }> = {
  down: { path: 'M8 51H36Q43 51 43 44V22L22 1L1 22V44Q1 51 8 51Z', viewBox: '0 0 44 52' },
  left: { path: 'M1 8V36Q1 43 8 43H30L51 22L30 1H8Q1 1 1 8Z', viewBox: '0 0 52 44' },
  right: { path: 'M51 8V36Q51 43 44 43H22L1 22L22 1H44Q51 1 51 8Z', viewBox: '0 0 52 44' },
  up: { path: 'M8 1H36Q43 1 43 8V30L22 51L1 30V8Q1 1 8 1Z', viewBox: '0 0 44 52' },
}

/** One arm of the D-pad, pointed towards its middle as on a controller, filled while it's held */
export function DpadArm({ direction, held }: Readonly<{ direction: DpadDirection; held: boolean }>) {
  const { path, viewBox } = arms[direction]
  return (
    <svg
      aria-hidden
      className={clsx(
        'pointer-events-none absolute inset-0 size-full transition-colors',
        held ? 'fill-(--accent-9) text-(--accent-9)' : 'fill-(--color-surface) text-(--gray-7)',
      )}
      data-arm={direction}
      preserveAspectRatio='none'
      stroke='currentColor'
      strokeLinejoin='round'
      strokeWidth='1.5'
      viewBox={viewBox}
    >
      <path d={path} vectorEffect='non-scaling-stroke' />
    </svg>
  )
}
