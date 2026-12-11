import type { ReactNode } from 'react'
import type { PadSlot } from '#@/input/gamepad-mapping.ts'
import type { DpadDirection } from './dpad-arm.tsx'
import { GamepadOutline } from './gamepad-outline.tsx'
import { PadKey, type PadKeyState } from './pad-key.tsx'

// The outline's sheet, and where each button is on it: its middle, and its size
const sheet = { height: 460, width: 640 }
const places: Record<
  PadSlot,
  { arm?: DpadDirection; height: number; round?: boolean; width: number; x: number; y: number }
> = {
  a: { height: 44, round: true, width: 44, x: 546, y: 208 },
  b: { height: 44, round: true, width: 44, x: 502, y: 252 },
  // The D-pad's arms meet at 136, 208, a little apart
  down: { arm: 'down', height: 52, width: 44, x: 136, y: 238 },
  l1: { height: 30, width: 120, x: 146, y: 66 },
  l2: { height: 34, width: 120, x: 146, y: 24 },
  l3: { height: 76, round: true, width: 76, x: 240, y: 276 },
  left: { arm: 'left', height: 44, width: 52, x: 106, y: 208 },
  r1: { height: 30, width: 120, x: 494, y: 66 },
  r2: { height: 34, width: 120, x: 494, y: 24 },
  r3: { height: 76, round: true, width: 76, x: 400, y: 276 },
  right: { arm: 'right', height: 44, width: 52, x: 166, y: 208 },
  select: { height: 28, round: true, width: 74, x: 276, y: 160 },
  start: { height: 28, round: true, width: 74, x: 364, y: 160 },
  up: { arm: 'up', height: 52, width: 44, x: 136, y: 178 },
  x: { height: 44, round: true, width: 44, x: 502, y: 164 },
  y: { height: 44, round: true, width: 44, x: 458, y: 208 },
}
const slots = Object.keys(places) as PadSlot[]

function placed({ height, width, x, y }: { height: number; width: number; x: number; y: number }) {
  return {
    height: `${(height / sheet.height) * 100}%`,
    left: `${(x / sheet.width) * 100}%`,
    top: `${(y / sheet.height) * 100}%`,
    width: `${(width / sheet.width) * 100}%`,
  }
}

/**
 * A controller as a wireframe, its buttons where the hands find them: the triggers over the shoulder buttons, the D-pad
 * under the left thumb, the four buttons under the right, Select and Start side by side in the middle, and the sticks
 * below, each of which is also the button it clicks. It keeps its shape at any width, down to a phone's
 */
export function GamepadPad({
  children,
  keys,
  sticks,
}: Readonly<{
  /** Under Select and Start: the buttons with no place of their own, such as Home */
  children?: ReactNode
  keys: Record<PadSlot, PadKeyState>
  /** Where each stick is, each axis from -1 to 1, on a controller whose sticks the browser can tell apart */
  sticks?: { left: [number, number]; right: [number, number] }
}>) {
  const stickOf: Partial<Record<PadSlot, [number, number]>> = sticks ? { l3: sticks.left, r3: sticks.right } : {}
  return (
    <div className='@container mx-auto w-full max-w-160 max-sm:-mx-2 max-sm:w-[calc(100%+1rem)]' data-pad=''>
      <div className='relative aspect-[640/460] w-full'>
        <GamepadOutline />
        {slots.map((slot) => (
          <div className='absolute -translate-1/2' key={slot} style={placed(places[slot])}>
            <PadKey
              arm={places[slot].arm}
              pad={keys[slot]}
              percent={slot === 'l2' || slot === 'r2'}
              round={places[slot].round}
              stick={stickOf[slot]}
            />
          </div>
        ))}
        <div
          className='absolute flex -translate-1/2 justify-center'
          style={{ left: '50%', top: `${(206 / sheet.height) * 100}%` }}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
