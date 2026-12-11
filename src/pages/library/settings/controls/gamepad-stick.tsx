import { clsx } from 'clsx'

/** One of a controller's sticks, a dot that follows it: a check that it reaches its edges and comes back to rest */
export function GamepadStick({ name, x, y }: Readonly<{ name?: string; x: number; y: number }>) {
  const pushed = Math.hypot(x, y) > 0.15
  return (
    <span className='flex items-center gap-1.5 text-xs font-semibold text-(--gray-11)'>
      {name}
      <span
        className={clsx(
          'relative block size-10 shrink-0 rounded-full border transition-colors',
          pushed ? 'border-(--accent-9)' : 'border-(--gray-6)',
        )}
        data-stick={`${x},${y}`}
      >
        <span
          className={clsx(
            'absolute size-2.5 -translate-1/2 rounded-full',
            pushed ? 'bg-(--accent-9)' : 'bg-(--gray-8)',
          )}
          style={{ left: `${50 + x * 37}%`, top: `${50 + y * 37}%` }}
        />
      </span>
    </span>
  )
}
