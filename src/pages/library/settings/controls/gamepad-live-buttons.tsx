import { clsx } from 'clsx'
import { getPadButtonName } from '#@/input/gamepad-mapping.ts'

/** Some of a controller's buttons, each lit while it's held: a check that the button reaches the app */
export function GamepadLiveButtons({
  buttons,
  held,
  standard,
}: Readonly<{
  /** The browser's numbers for the buttons to show */
  buttons: number[]
  held: boolean[]
  /** Whether the browser knows the controller's layout, so its buttons can be named */
  standard: boolean
}>) {
  return (
    <div className='flex flex-wrap gap-1.5'>
      {buttons.map((button) => {
        const { icon, name } = getPadButtonName(button, standard)
        return (
          <span
            className={clsx(
              'grid h-7 min-w-9 place-items-center rounded border px-2 text-xs font-semibold transition-colors',
              held[button] ? 'border-(--accent-9) bg-(--accent-9) text-white' : 'border-(--gray-6) text-(--gray-11)',
            )}
            data-held={held[button] ? '' : undefined}
            key={button}
          >
            {icon ? <span className={clsx('size-4', icon)} /> : name}
          </span>
        )
      })}
    </div>
  )
}
