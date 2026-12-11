import { clsx } from 'clsx'

/** A controller's sticks, each a dot that follows it: a check that a stick reaches its edges and comes back to rest */
export function GamepadSticks({ axes, standard }: Readonly<{ axes: number[]; standard: boolean }>) {
  const names = standard ? ['L', 'R'] : []
  const sticks = Array.from({ length: Math.floor(axes.length / 2) }, (_, stick) => ({
    name: names[stick] ?? `${stick + 1}`,
    x: axes[stick * 2],
    y: axes[stick * 2 + 1],
  }))
  return (
    <div className='flex flex-wrap gap-3'>
      {sticks.map(({ name, x, y }) => {
        const pushed = Math.hypot(x, y) > 0.15
        return (
          <span className='flex items-center gap-1.5 text-xs font-semibold text-(--gray-11)' key={name}>
            {name}
            <span
              className={clsx(
                'relative block size-10 rounded-full border transition-colors',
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
      })}
    </div>
  )
}
