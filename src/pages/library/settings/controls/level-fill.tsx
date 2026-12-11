import { clsx } from 'clsx'

/**
 * How far a button is pressed, as a bar filling its box from the left, under the box's text: pale while part way, so the
 * text over its edge stays readable, and solid once all the way
 */
export function LevelFill({ level }: Readonly<{ level: number }>) {
  if (level <= 0) {
    return null
  }
  return (
    <span
      aria-hidden
      className={clsx('absolute inset-y-0 left-0 bg-(--accent-9)', { 'opacity-35': level < 1 })}
      data-level={level}
      style={{ width: `${level * 100}%` }}
    />
  )
}
