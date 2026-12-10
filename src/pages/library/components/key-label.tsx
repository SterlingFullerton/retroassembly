import { Fragment } from 'react'

const arrowIcons: Record<string, string> = {
  '←': 'icon-[mdi--arrow-left]',
  '↑': 'icon-[mdi--arrow-up]',
  '→': 'icon-[mdi--arrow-right]',
  '↓': 'icon-[mdi--arrow-down]',
}
const arrowNames: Record<string, string> = { '←': 'Left', '↑': 'Up', '→': 'Right', '↓': 'Down' }

/**
 * A key's name in a hint, such as "Shift ↑ ↓ ← →", with its arrows drawn as icons. The app's fonts have no arrows, so
 * the system's font would draw them, heavier and on another baseline than the letters beside them
 */
export function KeyLabel({ children }: Readonly<{ children: string }>) {
  const parts = children.split(/(?<arrow>[←↑→↓])/u).filter(Boolean)
  // At least a line of text tall, so a key of arrows alone is as tall as one with letters
  return (
    <span className='inline-flex min-h-[1lh] items-center'>
      {parts.map((part, index) =>
        arrowIcons[part] ? (
          // The same key name in one label, such as "↑↓", needs each its own key
          <Fragment key={`${part}${index}`}>
            <span aria-hidden className={`${arrowIcons[part]} size-[1.15em]`} />
            <span className='sr-only'>{arrowNames[part]}</span>
          </Fragment>
        ) : (
          // Spaces that don't collapse: in a row of icons, a plain space between two would be dropped
          <Fragment key={`${part}${index}`}>{part.replaceAll(' ', '\u00A0')}</Fragment>
        ),
      )}
    </span>
  )
}
