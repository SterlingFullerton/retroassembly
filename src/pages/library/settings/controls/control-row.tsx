import type { ReactNode } from 'react'

/** One line of the controls: what it's for on the left, its key, button or menu on the right, and a note under them */
export function ControlRow({
  children,
  icon,
  note,
  text,
}: Readonly<{ children: ReactNode; icon?: ReactNode; note?: ReactNode; text?: string }>) {
  return (
    <div className='border-b border-(--gray-4) py-1.5'>
      <div className='flex min-h-8 items-center justify-between gap-3'>
        <span className='flex min-w-0 items-center gap-2 text-sm'>
          <span className='flex min-w-12 shrink-0 justify-center text-xs font-semibold text-(--color-text)/70 max-[360px]:min-w-9'>
            {icon}
          </span>
          {text ? <span className='leading-tight break-words'>{text}</span> : null}
        </span>
        {children}
      </div>
      {note}
    </div>
  )
}
