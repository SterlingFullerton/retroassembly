import type { ReactNode } from 'react'
import type { PadSlot } from '#@/input/gamepad-mapping.ts'
import { GamepadStick } from './gamepad-stick.tsx'
import { PadKey, type PadKeyState } from './pad-key.tsx'

const cluster = 'grid w-28 shrink-0 sm:w-32 grid-cols-3 grid-rows-3 gap-1'
const shoulders = 'flex w-28 shrink-0 sm:w-32 flex-col gap-1.5'

/**
 * A controller, its buttons where the hands find them: the triggers over the shoulder buttons, the D-pad under the left
 * thumb, the four buttons under the right, Select and Start between, and the sticks below with the buttons they click.
 * Narrow enough for a phone
 */
export function GamepadPad({
  children,
  keys,
  sticks,
}: Readonly<{
  /** Between the sticks: the buttons with no place of their own, such as Home */
  children?: ReactNode
  keys: Record<PadSlot, PadKeyState>
  /** Where each stick is, each axis from -1 to 1, on a controller whose sticks the browser can tell apart */
  sticks?: { left: [number, number]; right: [number, number] }
}>) {
  return (
    <div className='mx-auto grid w-full max-w-xl grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-4' data-pad=''>
      <div className={shoulders}>
        <PadKey pad={keys.l2} percent />
        <PadKey pad={keys.l1} />
      </div>
      <div />
      <div className={shoulders}>
        <PadKey pad={keys.r2} percent />
        <PadKey pad={keys.r1} />
      </div>

      <div className={cluster}>
        <PadKey className='col-start-2 row-start-1' pad={keys.up} />
        <PadKey className='col-start-1 row-start-2' pad={keys.left} />
        <PadKey className='col-start-3 row-start-2' pad={keys.right} />
        <PadKey className='col-start-2 row-start-3' pad={keys.down} />
      </div>
      <div className='flex flex-col items-center justify-center gap-1.5 sm:flex-row'>
        <PadKey className='sm:w-20' pad={keys.select} />
        <PadKey className='sm:w-20' pad={keys.start} />
      </div>
      <div className={cluster}>
        <PadKey className='col-start-2 row-start-1' pad={keys.x} />
        <PadKey className='col-start-1 row-start-2' pad={keys.y} />
        <PadKey className='col-start-3 row-start-2' pad={keys.a} />
        <PadKey className='col-start-2 row-start-3' pad={keys.b} />
      </div>

      <div className='flex w-28 items-center gap-2 sm:w-32'>
        {sticks ? <GamepadStick x={sticks.left[0]} y={sticks.left[1]} /> : null}
        <div className='min-w-0 flex-1'>
          <PadKey pad={keys.l3} />
        </div>
      </div>
      <div className='flex justify-center'>{children}</div>
      <div className='flex w-28 items-center gap-2 sm:w-32'>
        <div className='min-w-0 flex-1'>
          <PadKey pad={keys.r3} />
        </div>
        {sticks ? <GamepadStick x={sticks.right[0]} y={sticks.right[1]} /> : null}
      </div>
    </div>
  )
}
