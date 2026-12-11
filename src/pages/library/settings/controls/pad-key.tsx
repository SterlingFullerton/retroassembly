import { clsx } from 'clsx'
import type { PadButtonName } from '#@/input/gamepad-mapping.ts'
import { BindingButton } from './binding-button.tsx'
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
  /** The controller's button at this place */
  shown: PadButtonName
}

/** One place on the drawn controller: the button there, lit while it's held and filled by how far it's pressed */
export function PadKey({
  className,
  pad,
  percent = false,
}: Readonly<{ className?: string; pad: PadKeyState; percent?: boolean }>) {
  const { label, level, listening = false, onPick, shown } = pad
  const picture = shown.face ? <FaceButton position={shown.face} size={22} /> : undefined
  if (onPick) {
    return (
      <BindingButton
        className={clsx('h-10 w-full text-xs', className)}
        label={label}
        level={level}
        listening={listening}
        onPick={onPick}
        percent={percent}
        value={shown.name}
      >
        {picture}
      </BindingButton>
    )
  }
  return (
    <span
      className={clsx(
        'relative grid h-10 w-full place-items-center overflow-hidden rounded-md border px-1 text-xs font-semibold transition-colors',
        level > 0 ? 'border-(--accent-9)' : 'border-(--gray-6)',
        level >= 1 ? 'text-white' : 'text-(--gray-11)',
        className,
      )}
      data-held={level > 0 ? '' : undefined}
      title={label}
    >
      <LevelFill level={level} />
      <span className='relative grid place-items-center'>{picture ?? shown.name}</span>
    </span>
  )
}
