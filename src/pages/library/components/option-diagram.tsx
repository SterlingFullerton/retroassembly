import type { OptionDiagram as Diagram } from '#@/constants/core-options/types.d.ts'

/**
 * A small drawing of what an emulator option's value does (see CoreOption's diagrams): the DS's screens as a layout
 * places them. The top screen is an outline and the bottom one, the touch screen, is filled, in the text's colour.
 * Beside the value's name, which says the same in words, so it's hidden from a screen reader
 */
export function OptionDiagram({ diagram }: Readonly<{ diagram: Diagram }>) {
  return (
    <svg aria-hidden className='h-5 w-7 shrink-0' data-testid='option-diagram' viewBox='0 0 28 20'>
      {diagram.map(({ h, screen, w, x, y }) => (
        <rect
          fill='currentColor'
          fillOpacity={screen === 'bottom' ? 0.6 : 0}
          height={h}
          key={`${screen}-${x}-${y}`}
          rx={1}
          stroke='currentColor'
          strokeWidth={1.25}
          width={w}
          x={x}
          y={y}
        />
      ))}
    </svg>
  )
}
