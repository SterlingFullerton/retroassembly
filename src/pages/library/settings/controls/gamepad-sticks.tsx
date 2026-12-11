import { GamepadStick } from './gamepad-stick.tsx'

/** The sticks of a controller whose layout the browser doesn't know: its axes two by two, numbered */
export function GamepadSticks({ axes }: Readonly<{ axes: number[] }>) {
  const sticks = Array.from({ length: Math.floor(axes.length / 2) }, (_, stick) => stick)
  return (
    <div className='flex flex-wrap gap-3'>
      {sticks.map((stick) => (
        <GamepadStick key={stick} name={`${stick + 1}`} x={axes[stick * 2]} y={axes[stick * 2 + 1]} />
      ))}
    </div>
  )
}
