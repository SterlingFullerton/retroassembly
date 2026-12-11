import { clsx } from 'clsx'
import { getPadButtonName } from '#@/input/gamepad-mapping.ts'
import { FaceButton } from './face-button.tsx'
import { LevelFill } from './level-fill.tsx'

/**
 * Some of a controller's buttons, each lit while it's held and filled by how far it's pressed: a check that the button
 * reaches the app, and that a trigger travels all the way
 */
export function GamepadLiveButtons({
  buttons,
  levels,
  small = false,
  standard,
}: Readonly<{
  /** The browser's numbers for the buttons to show */
  buttons: number[]
  /** How far each of the controller's buttons is pressed, from 0 to 1 */
  levels: number[]
  /** On the drawn controller, sized by it */
  small?: boolean
  /** Whether the browser knows the controller's layout, so its buttons can be named */
  standard: boolean
}>) {
  return (
    <div className='flex flex-wrap gap-1.5'>
      {buttons.map((button) => {
        const { face, name } = getPadButtonName(button, standard)
        const level = levels[button] ?? 0
        return (
          <span
            className={clsx(
              'relative grid place-items-center overflow-hidden rounded-full border bg-(--color-surface) font-semibold transition-colors',
              small
                ? 'h-[clamp(16px,4.4cqw,28px)] px-[1.2cqw] text-[clamp(8px,1.9cqw,12px)]'
                : 'h-7 min-w-9 rounded-sm! px-2 text-xs',
              level > 0 ? 'border-(--accent-9)' : 'border-(--gray-6)',
              level >= 1 ? 'text-white' : 'text-(--gray-11)',
            )}
            data-held={level > 0 ? '' : undefined}
            key={button}
          >
            <LevelFill level={level} />
            <span className='relative grid place-items-center'>
              {face ? <FaceButton className='size-5' position={face} /> : name}
            </span>
          </span>
        )
      })}
    </div>
  )
}
