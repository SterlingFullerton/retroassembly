import { Kbd } from '@radix-ui/themes'
import { type ReactNode, type RefObject, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyLabel } from '#@/pages/library/components/key-label.tsx'
import { useConfirmButtonStyle } from '#@/pages/library/hooks/use-confirm-button-style.ts'
import { useGamepads } from '#@/pages/library/hooks/use-gamepads.ts'
import { useKeyboardHints } from '#@/pages/library/hooks/use-touch-controls.ts'

/** The height of the bar, which the viewer leaves clear: the page's own bar is as tall */
export const mediaViewerKeysHeight = 48

/** Whether the bar shows: on a screen wide enough for the page's own bar, and not on a touch screen alone */
export function useMediaViewerKeysShown() {
  const keyboardHints = useKeyboardHints()
  const [wide, setWide] = useState(() => globalThis.matchMedia?.('(min-width: 64rem)').matches ?? false)
  useEffect(() => {
    const query = globalThis.matchMedia?.('(min-width: 64rem)')
    if (!query) {
      return
    }
    function update() {
      setWide(query.matches)
    }
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return keyboardHints && wide
}

/**
 * Whether the focus is in an embedded video, such as YouTube's. The page doesn't get the keys pressed there, so Escape
 * and the arrows don't work until the focus leaves it
 */
function useFocusInFrame(container: RefObject<HTMLElement | null>) {
  const [inFrame, setInFrame] = useState(false)
  useEffect(() => {
    const abortController = new AbortController()
    const { signal } = abortController
    // A click in the frame only blurs the page; the focus has moved by the time the next task runs
    function update() {
      setTimeout(() => {
        const { activeElement } = document
        setInFrame(activeElement instanceof HTMLIFrameElement && Boolean(container.current?.contains(activeElement)))
      }, 0)
    }
    globalThis.addEventListener('blur', update, { signal })
    globalThis.addEventListener('focus', update, { signal })
    document.addEventListener('focusin', update, { signal })
    document.addEventListener('focusout', update, { signal })
    return () => abortController.abort()
  }, [container])
  return inFrame
}

// With `shift`, Shift and the key pressed together: two keys joined by a plus, as in the status bar's Jump
function Key({ children, label, shift = false }: Readonly<{ children: ReactNode; label: string; shift?: boolean }>) {
  return (
    <span className='flex items-center gap-2'>
      {shift ? (
        <>
          <Kbd className='text-xs! text-(--accent-9)!' size='1'>
            Shift
          </Kbd>
          +
        </>
      ) : null}
      <Kbd className='text-xs! text-(--accent-9)!' size='1'>
        {children}
      </Kbd>
      {label}
    </span>
  )
}

const rightButtonIcon = <span className='icon-[mdi--gamepad-circle-right] text-white' />
const downButtonIcon = <span className='icon-[mdi--gamepad-circle-down] text-white' />

/** The media viewer's own bar of keys, over the page's, in its place at the bottom */
export function MediaViewerKeys({
  container,
  playable,
  several,
}: Readonly<{ container: RefObject<HTMLElement | null>; playable: boolean; several: boolean }>) {
  const { t } = useTranslation()
  const { connected } = useGamepads()
  const confirmButtonStyle = useConfirmButtonStyle()
  const inFrame = useFocusInFrame(container)

  let keys: ReactNode
  if (connected) {
    // A controller is read by the page itself, so its buttons work with the focus in a video too
    keys = (
      <>
        {several ? (
          <span className='flex items-center gap-2'>
            <span className='icon-[mdi--gamepad] text-white' />
            {t('game.media.previousNext')}
          </span>
        ) : null}
        {playable ? (
          <span className='flex items-center gap-2'>
            {{ nintendo: rightButtonIcon, xbox: downButtonIcon }[confirmButtonStyle]}
            {t('game.media.playPause')}
          </span>
        ) : null}
        <span className='flex items-center gap-2'>
          {{ nintendo: downButtonIcon, xbox: rightButtonIcon }[confirmButtonStyle]}
          {t('common.close')}
        </span>
      </>
    )
  } else if (inFrame) {
    keys = (
      <Key label={t('game.media.leaveVideo')} shift>
        Tab
      </Key>
    )
  } else {
    keys = (
      <>
        {playable ? <Key label={t('game.media.playPause')}>Space</Key> : null}
        {several ? (
          <Key label={t('game.media.previousNext')}>
            <KeyLabel>← →</KeyLabel>
          </Key>
        ) : null}
        <Key label={t('common.close')}>Esc</Key>
      </>
    )
  }

  return (
    <div
      className='fixed right-0 bottom-0 left-0 z-50 flex items-center justify-end gap-4 bg-(--accent-9) pr-8 text-sm font-medium text-white'
      data-brand-surface
      style={{ height: mediaViewerKeysHeight }}
    >
      {keys}
    </div>
  )
}
