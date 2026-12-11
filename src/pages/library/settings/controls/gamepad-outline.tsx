/**
 * The outline of a controller, as a wireframe behind its buttons: a plain shell with two grips, and the wells of the
 * sticks. It's no one maker's. Drawn on a 640 by 460 sheet, which the buttons are placed on too (see GamepadPad); the
 * triggers and shoulder buttons sit above it, apart
 */
export function GamepadOutline() {
  return (
    <svg
      aria-hidden
      className='absolute inset-0 size-full text-(--gray-8)'
      fill='none'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth='1.5'
      viewBox='0 0 640 460'
    >
      <path
        className='fill-(--gray-2)'
        d='M124 118C146 106 178 102 206 102H434C462 102 494 106 516 118C574 136 606 214 616 312C624 382 612 442 576 448C546 452 526 414 506 368C494 342 474 332 446 332H194C166 332 146 342 134 368C114 414 94 452 64 448C28 442 16 382 24 312C34 214 66 136 124 118Z'
        strokeWidth='2'
        vectorEffect='non-scaling-stroke'
      />
      <path
        d='M84 330C74 368 68 400 62 424M556 330C566 368 572 400 578 424'
        opacity='0.5'
        vectorEffect='non-scaling-stroke'
      />
      <circle className='fill-(--gray-3)' cx='240' cy='276' r='46' vectorEffect='non-scaling-stroke' />
      <circle className='fill-(--gray-3)' cx='400' cy='276' r='46' vectorEffect='non-scaling-stroke' />
    </svg>
  )
}
