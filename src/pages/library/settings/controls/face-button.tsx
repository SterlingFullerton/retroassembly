import type { FacePosition } from '#@/input/gamepad-mapping.ts'

const dots: Record<FacePosition, [number, number]> = {
  bottom: [12, 19],
  left: [5, 12],
  right: [19, 12],
  top: [12, 5],
}

/**
 * One of the four buttons under the right thumb, by where it is: that one solid and the other three faint, so the
 * position reads at a glance. Its letter isn't used, as it differs between makers
 */
export function FaceButton({
  className = 'size-6',
  position,
}: Readonly<{ className?: string; position: FacePosition }>) {
  return (
    <svg aria-hidden className={className} data-face={position} fill='none' viewBox='0 0 24 24'>
      {Object.entries(dots).map(([name, [x, y]]) =>
        name === position ? (
          <circle cx={x} cy={y} fill='currentColor' key={name} r='4.5' />
        ) : (
          <circle cx={x} cy={y} key={name} opacity='0.4' r='3.25' stroke='currentColor' strokeWidth='1.25' />
        ),
      )}
    </svg>
  )
}
