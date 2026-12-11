import { clsx } from 'clsx'
import type { PadButtonName } from '#@/input/gamepad-mapping.ts'
import { BindingButton } from './binding-button.tsx'
import { DpadArm, type DpadDirection } from './dpad-arm.tsx'
import { FaceButton } from './face-button.tsx'
import { LevelFill } from './level-fill.tsx'

export interface PadKeyState {
  /** What the place is for, such as Up or L1 */
  label: string
  /** How far its button is pressed, from 0 to 1 */
  level: number
  listening?: boolean
  /** With this the key can be pressed, to be given another of the controller's buttons */
  onPick?: () => void
  /** Nothing is written in it: where it is says what it is */
  plain?: boolean
  /** The controller's button at this place */
  shown: PadButtonName
}

// Sized by the drawing it's on, so it keeps its place at any width
const sized = 'size-full px-0.5 text-[clamp(9px,2cqw,13px)]'

/**
 * One place on the drawn controller, filling the room it's given there: the button at it, lit while it's held and
 * filled by how far it's pressed. A stick's is round, with a dot that follows the stick
 */
// Its arrow sits in the arm's square end, clear of the point
const armRoom: Record<DpadDirection, string> = {
  down: 'pt-[32%]',
  left: 'pr-[28%]',
  right: 'pl-[28%]',
  up: 'pb-[32%]',
}

export function PadKey({
  arm,
  pad,
  percent = false,
  round = false,
  stick,
}: Readonly<{
  /** An arm of the D-pad, drawn pointing to its middle */
  arm?: DpadDirection
  pad: PadKeyState
  percent?: boolean
  round?: boolean
  stick?: [number, number]
}>) {
  const { label, level, listening = false, onPick, plain = false, shown } = pad
  const picture = shown.face ? (
    <FaceButton className='size-[clamp(12px,4.2cqw,24px)]' position={shown.face} />
  ) : undefined
  const pushed = stick ? Math.hypot(stick[0], stick[1]) > 0.15 : false
  const dot = stick ? (
    <span
      className={clsx(
        'pointer-events-none absolute size-1/4 -translate-1/2 rounded-full',
        pushed ? 'bg-(--accent-9)' : 'bg-(--gray-8)',
      )}
      data-stick={`${stick[0]},${stick[1]}`}
      style={{ left: `${50 + stick[0] * 32}%`, top: `${50 + stick[1] * 32}%` }}
    />
  ) : undefined
  // The stick's name sits under its dot
  const shape = clsx(arm ? armRoom[arm] : undefined, { 'items-end! pb-[8%]': stick && !plain, 'rounded-full!': round })
  const drawn = arm ? <DpadArm direction={arm} held={level > 0} /> : dot
  const written = plain ? '' : (picture ?? shown.name)

  if (onPick) {
    return (
      <BindingButton
        className={clsx(sized, shape, { 'border-(--accent-9)!': pushed })}
        label={label}
        level={level}
        listening={listening}
        onPick={onPick}
        bare={Boolean(arm)}
        overlay={drawn}
        percent={percent}
        value={shown.name}
      >
        {plain ? <span /> : picture}
      </BindingButton>
    )
  }
  return (
    <span
      className={clsx(
        'relative grid place-items-center overflow-hidden rounded-md border bg-(--color-surface) font-semibold transition-colors',
        sized,
        arm ? 'border-transparent bg-transparent!' : undefined,
        !arm && (level > 0 || pushed ? 'border-(--accent-9)' : 'border-(--gray-7)'),
        level >= 1 ? 'text-white' : 'text-(--gray-11)',
        shape,
      )}
      data-held={level > 0 ? '' : undefined}
      title={label}
    >
      {arm ? null : <LevelFill level={level} />}
      {drawn}
      <span className='relative grid place-items-center'>{written}</span>
    </span>
  )
}
