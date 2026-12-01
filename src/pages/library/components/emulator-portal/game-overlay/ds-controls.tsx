import { clsx } from 'clsx'
import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { twMerge } from 'tailwind-merge'
import { DPad } from './dpad.tsx'
import { TopBarButton, TopBarButtons } from './top-bar-buttons.tsx'
import { VirtualGamepadButton } from './virtual-gamepad-button.tsx'

// On DS in portrait the controls fill one strip under the game: L and R in its top corners, and the d-pad and the face
// buttons on either side. In landscape the game takes the whole height and the controls go to its sides, as on the N64:
// L and R up top, the d-pad low on the left, the face buttons low on the right. Select and Start are in the top bar
// beside pause. Flat, translucent buttons turn white while pressed. Mic, for games you blow into or shout at, sits at
// the bottom between the d-pad and the face buttons in portrait, and after Start in landscape: DeSmuME can't hear a real microphone, so while it's held the game hears the sound of blowing instead.
const dsButton = 'bg-white/9 text-white/80 data-[touching=true]:bg-white/85 data-[touching=true]:text-black'

export function DSControls({
  controls,
  visible,
}: Readonly<{
  controls: RefObject<HTMLDivElement | null>
  visible: boolean
}>) {
  const { t } = useTranslation()
  return (
    <>
      <TopBarButtons visible={visible}>
        <TopBarButton buttonName='select'>SELECT</TopBarButton>
        <TopBarButton buttonName='start'>START</TopBarButton>
      </TopBarButtons>
      <div
        className={twMerge(
          'bottom-safe tablet:portrait:h-60 absolute inset-x-0 h-50',
          // Covers the whole screen in landscape, so only its buttons take touches: the game's touchscreen is between them
          'landscape:top-safe landscape:pointer-events-none landscape:h-auto landscape:*:pointer-events-auto',
          clsx({ hidden: !visible }),
        )}
        ref={controls}
      >
        <VirtualGamepadButton
          buttonName='l'
          className={twMerge(
            dsButton,
            'touch-tall-down tablet:h-11 tablet:w-36 absolute top-0 left-0 h-7.5 w-30 rounded-br-2xl',
            'landscape:left-safe-offset-3 landscape:top-14 landscape:h-11 landscape:w-36 landscape:rounded-2xl',
          )}
        >
          L
        </VirtualGamepadButton>
        <VirtualGamepadButton
          buttonName='r'
          className={twMerge(
            dsButton,
            'touch-tall-down tablet:h-11 tablet:w-36 absolute top-0 right-0 h-7.5 w-30 rounded-bl-2xl',
            'landscape:right-safe-offset-3 landscape:top-14 landscape:h-11 landscape:w-36 landscape:rounded-2xl',
          )}
        >
          R
        </VirtualGamepadButton>

        <VirtualGamepadButton
          buttonName='l3'
          className={twMerge(
            dsButton,
            'touch-tall absolute bottom-4 left-1/2 h-8 w-15 -translate-x-1/2 rounded-full text-[11px] font-bold tracking-wider max-[359px]:portrait:w-8',
            'landscape:left-safe-offset-39 landscape:top-2.5 landscape:bottom-auto landscape:h-6 landscape:translate-x-0',
          )}
          aria-label={t('onScreen.mic')}
          title={t('onScreen.mic')}
        >
          <span className='icon-[mdi--microphone] size-3.5' />
          {/* Phones narrower than 360 points leave room only for the icon between the d-pad and the face buttons */}
          <span className='max-[359px]:portrait:hidden'>MIC</span>
        </VirtualGamepadButton>

        {/* The d-pad */}
        <DPad
          className={twMerge(
            'tablet:portrait:top-13 tablet:portrait:left-4 tablet:size-42 absolute top-10.5 left-2.5 size-36',
            'landscape:left-safe-offset-4 landscape:top-auto landscape:bottom-14',
          )}
        />

        <div
          className={twMerge(
            'tablet:portrait:top-13 tablet:portrait:right-4 tablet:size-42 tablet:text-lg tablet:*:size-14 absolute top-10.5 right-2.5 grid size-36 grid-cols-3 grid-rows-3 font-semibold *:size-12 *:rounded-full',
            'landscape:right-safe-offset-4 landscape:top-auto landscape:bottom-14',
          )}
        >
          <VirtualGamepadButton buttonName='x' className={twMerge(dsButton, 'col-start-2 row-start-1')} group='face'>
            X
          </VirtualGamepadButton>
          <VirtualGamepadButton buttonName='y' className={twMerge(dsButton, 'col-start-1 row-start-2')} group='face'>
            Y
          </VirtualGamepadButton>
          <VirtualGamepadButton buttonName='a' className={twMerge(dsButton, 'col-start-3 row-start-2')} group='face'>
            A
          </VirtualGamepadButton>
          <VirtualGamepadButton buttonName='b' className={twMerge(dsButton, 'col-start-2 row-start-3')} group='face'>
            B
          </VirtualGamepadButton>
        </div>
      </div>
    </>
  )
}
