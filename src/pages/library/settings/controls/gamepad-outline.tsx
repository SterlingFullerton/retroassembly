/**
 * The outline of a controller, as a wireframe behind its buttons: the shell, its two long grips and the triggers'
 * housings, the darker panel down its middle that holds the touchpad and the sticks, the touchpad with a light bar at
 * each side, the wells of the sticks and the mute bar. Drawn on a 640 by 460 sheet, which the buttons are placed on too
 * (see GamepadPad)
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
      {/* The triggers' housings, behind the shell */}
      <path
        className='fill-(--gray-3)'
        d='M80 150V30C80 16 90 8 104 8H188C202 8 212 16 212 30V100M428 100V30C428 16 438 8 452 8H536C550 8 560 16 560 30V150'
        vectorEffect='non-scaling-stroke'
      />
      <path
        className='fill-(--gray-2)'
        d='M124 112C146 98 178 94 206 94H434C462 94 494 98 516 112C574 130 606 212 616 312C624 382 612 442 576 448C546 452 526 414 506 368C494 342 474 332 446 332H194C166 332 146 342 134 368C114 414 94 452 64 448C28 442 16 382 24 312C34 212 66 130 124 112Z'
        strokeWidth='2'
        vectorEffect='non-scaling-stroke'
      />
      <path
        className='fill-(--gray-4)'
        d='M236 94H404C406 140 410 178 426 208C442 240 458 280 468 336C462 334 454 332 446 332H194C186 332 178 334 172 336C182 280 198 240 214 208C230 178 234 140 236 94Z'
        vectorEffect='non-scaling-stroke'
      />
      <path
        className='fill-(--gray-2)'
        d='M270 102H370C378 102 383 108 382 116L376 186C375 194 369 199 361 199H279C271 199 265 194 264 186L258 116C257 108 262 102 270 102Z'
        vectorEffect='non-scaling-stroke'
      />
      {/* The light bars, the grips' creases and the mute bar */}
      <path
        className='text-(--accent-8)'
        d='M247 106L254 190M393 106L386 190'
        strokeWidth='3'
        vectorEffect='non-scaling-stroke'
      />
      <path
        d='M84 330C74 368 68 400 62 424M556 330C566 368 572 400 578 424'
        opacity='0.5'
        vectorEffect='non-scaling-stroke'
      />
      <rect height='8' rx='4' vectorEffect='non-scaling-stroke' width='28' x='306' y='304' />
      <circle className='fill-(--gray-3)' cx='240' cy='276' r='46' vectorEffect='non-scaling-stroke' />
      <circle className='fill-(--gray-3)' cx='400' cy='276' r='46' vectorEffect='non-scaling-stroke' />
    </svg>
  )
}
