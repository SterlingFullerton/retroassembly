import useEmblaCarousel from 'embla-carousel-react'
import { noop } from 'es-toolkit'
import { AnimatePresence, motion } from 'motion/react'
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RadixThemePortal } from '#@/pages/components/radix-theme-portal.tsx'
import { offControllerPress, onControllerPress } from '#@/pages/library/utils/spatial-navigation.ts'
import { CarouselSlide } from './carousel-slide.tsx'
import { MediaViewerKeys, mediaViewerKeysHeight, useMediaViewerKeysShown } from './media-viewer-keys.tsx'

export interface MediaItem {
  type: 'cbz' | 'file' | 'image' | 'pdf' | 'video' | 'youtube'
  src: string
}

interface GameMediaCarouselProps {
  items: MediaItem[]
  initialIndex: number
  originRect: DOMRect | null
  open: boolean
  onClose: (currentIndex: number) => void
  onSlideChange: (index: number) => void
  /** What it shows, for screen readers */
  ariaLabel?: string
}

/** Tab and Shift+Tab go round the viewer's own buttons */
function keepTabInside(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Tab') {
    return
  }
  const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('button, iframe, video[controls]')]
  const first = buttons.at(0)
  const last = buttons.at(-1)
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}

/** Sends a command to an embedded YouTube player, which takes them as it was loaded with enablejsapi */
function tellYouTube(iframe: HTMLIFrameElement, message: Record<string, unknown>) {
  iframe.contentWindow?.postMessage(JSON.stringify(message), '*')
}

export function GameMediaCarousel({
  ariaLabel,
  items,
  initialIndex,
  originRect,
  open,
  onClose,
  onSlideChange,
}: Readonly<GameMediaCarouselProps>) {
  const { t } = useTranslation()
  const [emblaRef, emblaApi] = useEmblaCarousel({ startIndex: initialIndex })
  const [canScrollPrev, setCanScrollPrev] = useState(false)
  const [canScrollNext, setCanScrollNext] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  const currentIndexRef = useRef(currentIndex)
  const videoRefs = useMemo(() => new Map<number, HTMLVideoElement>(), [])
  const youtubeRefs = useMemo(() => new Map<number, HTMLIFrameElement>(), [])
  const viewerRef = useRef<HTMLDivElement>(null)
  const keysShown = useMediaViewerKeysShown()

  const onEmblaSelect = useCallback(() => {
    if (!emblaApi) {
      return
    }
    const idx = emblaApi.selectedScrollSnap()
    setCanScrollPrev(emblaApi.canScrollPrev())
    setCanScrollNext(emblaApi.canScrollNext())
    setCurrentIndex(idx)
    currentIndexRef.current = idx
    onSlideChange(idx)
    for (const [i, video] of videoRefs) {
      if (i !== idx) {
        video.pause()
      }
    }
    for (const [i, iframe] of youtubeRefs) {
      if (i !== idx) {
        tellYouTube(iframe, { args: '', event: 'command', func: 'pauseVideo' })
      }
    }
  }, [emblaApi, onSlideChange, videoRefs, youtubeRefs])

  useEffect(() => {
    if (!emblaApi) {
      return
    }
    let active = true
    queueMicrotask(() => {
      if (active) {
        onEmblaSelect()
      }
    })
    emblaApi.on('select', onEmblaSelect)
    emblaApi.on('reInit', onEmblaSelect)
    return () => {
      active = false
      emblaApi.off('select', onEmblaSelect)
      emblaApi.off('reInit', onEmblaSelect)
    }
  }, [emblaApi, onEmblaSelect])

  const handleClose = useCallback(() => {
    onClose(currentIndexRef.current)
  }, [onClose])

  // Open, the viewer is a window of its own: its keys go to it before the page's (which would otherwise move the focus
  // behind it, or leave the page on Back), the focus moves into it, and goes back where it was when it closes
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) {
      return
    }
    const abortController = new AbortController()
    const { signal } = abortController
    const focusedBefore = document.activeElement instanceof HTMLElement ? document.activeElement : undefined

    // Whether each YouTube video is playing, as its player reports it, which it does once asked to: when the viewer opens,
    // and as each player loads
    const playing = new WeakMap<HTMLIFrameElement, boolean>()
    for (const iframe of youtubeRefs.values()) {
      tellYouTube(iframe, { channel: 'widget', event: 'listening', id: 1 })
      iframe.addEventListener('load', () => tellYouTube(iframe, { channel: 'widget', event: 'listening', id: 1 }), {
        signal,
      })
    }
    globalThis.addEventListener(
      'message',
      (event) => {
        const iframe = [...youtubeRefs.values()].find(({ contentWindow }) => contentWindow === event.source)
        if (!iframe || typeof event.data !== 'string') {
          return
        }
        try {
          const { info } = JSON.parse(event.data) as { info?: { playerState?: number } }
          // 1 is playing, and 3 is buffering on the way to it
          if (typeof info?.playerState === 'number') {
            playing.set(iframe, info.playerState === 1 || info.playerState === 3)
          }
        } catch {}
      },
      { signal },
    )

    /** Space plays or pauses the video on show, so the keyboard needn't go into YouTube's player, where Escape and the arrows stop working */
    function playOrPause() {
      const index = currentIndexRef.current
      const video = videoRefs.get(index)
      if (video) {
        if (video.paused) {
          // oxlint-disable-next-line promise/prefer-await-to-then -- a key press needn't wait for it, and a refused play changes nothing
          video.play().catch(noop)
        } else {
          video.pause()
        }
        return true
      }
      const iframe = youtubeRefs.get(index)
      if (iframe) {
        tellYouTube(iframe, { args: '', event: 'command', func: playing.get(iframe) ? 'pauseVideo' : 'playVideo' })
        return true
      }
      return false
    }

    // A controller sends no keys, so its buttons are taken here: left and right turn the slides, as the arrow keys do,
    // and up and down stay put. Confirm plays or pauses the video on show rather than pressing Close, which has the
    // focus and which the back button does anyway; on Previous or Next, where the mouse can leave the focus, it presses
    // them
    onControllerPress((press) => {
      if (press === 'confirm') {
        const { activeElement } = document
        const onTurn = activeElement instanceof HTMLButtonElement && activeElement !== closeRef.current
        return !onTurn && playOrPause()
      }
      if (press === 'left') {
        emblaApi?.scrollPrev()
      } else if (press === 'right') {
        emblaApi?.scrollNext()
      }
      return true
    })

    globalThis.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopImmediatePropagation()
          handleClose()
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          event.stopImmediatePropagation()
          emblaApi?.scrollPrev()
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          event.stopImmediatePropagation()
          emblaApi?.scrollNext()
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          event.stopImmediatePropagation()
        } else if (event.key === ' ' && !(event.target instanceof HTMLVideoElement) && playOrPause()) {
          // Not on a video's own controls, which take Space themselves
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      },
      { capture: true, signal },
    )
    // A button pressed with Space goes on its key up, so that's kept from the focused button, Close
    globalThis.addEventListener(
      'keyup',
      (event) => {
        const index = currentIndexRef.current
        if (
          event.key === ' ' &&
          !(event.target instanceof HTMLVideoElement) &&
          (videoRefs.has(index) || youtubeRefs.has(index))
        ) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      },
      { capture: true, signal },
    )

    // Leaving an embedded video with Shift+Tab, the browser moves the focus to what comes before it on the page, behind the
    // viewer; it goes to the viewer's Close button instead. The video pauses as the focus leaves it for one of the viewer's
    // buttons, as it can't be paused from there
    let focusedFrame: HTMLIFrameElement | undefined
    document.addEventListener(
      'focusin',
      (event) => {
        const { target } = event
        if (target instanceof HTMLIFrameElement) {
          focusedFrame = target
          return
        }
        if (focusedFrame) {
          tellYouTube(focusedFrame, { args: '', event: 'command', func: 'pauseVideo' })
        }
        focusedFrame = undefined
        if (target instanceof Node && viewerRef.current && !viewerRef.current.contains(target)) {
          closeRef.current?.focus({ preventScroll: true })
        }
      },
      { signal },
    )

    document.body.style.overflow = 'hidden'
    requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))

    return () => {
      abortController.abort()
      offControllerPress()
      document.body.style.overflow = ''
      focusedBefore?.focus({ preventScroll: true })
    }
  }, [open, handleClose, emblaApi, videoRefs, youtubeRefs])

  const panelAnimProps = useMemo(() => {
    if (!originRect) {
      return {
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.95 },
        initial: { opacity: 0, scale: 0.95 },
      }
    }
    const left = Math.round(originRect.left)
    const top = Math.round(originRect.top)
    const width = Math.round(originRect.width)
    const height = Math.round(originRect.height)
    return {
      // Clear of the bar of keys, when it shows
      animate: {
        height: Math.round(window.innerHeight * 0.9) - (keysShown ? mediaViewerKeysHeight : 0),
        left: Math.round(window.innerWidth * 0.05),
        top: Math.round(window.innerHeight * 0.05),
        width: Math.round(window.innerWidth * 0.9),
      },
      exit: { height, left, top, width },
      initial: { height, left, top, width },
    }
  }, [originRect, keysShown])

  return (
    <RadixThemePortal>
      <AnimatePresence>
        {open ? (
          // The Back key closes it as it does a window; Tab stays in it
          <motion.div
            aria-label={ariaLabel}
            aria-modal='true'
            exit={{ opacity: 1 }}
            key='viewer'
            onKeyDown={keepTabInside}
            ref={viewerRef}
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a <dialog> would sit above the viewer's own animation
            role='dialog'
          >
            {/* Backdrop */}
            <motion.div
              animate={{ opacity: 1 }}
              aria-hidden
              className='fixed inset-0 z-50 cursor-default bg-black/80'
              exit={{ opacity: 0 }}
              initial={{ opacity: 0 }}
              onClick={handleClose}
            />
            {/* Panel */}
            <motion.div
              animate={panelAnimProps.animate}
              className='fixed z-50'
              exit={panelAnimProps.exit}
              initial={panelAnimProps.initial}
              onClick={(e) => e.stopPropagation()}
            >
              <div className='flex h-full flex-col overflow-hidden' ref={emblaRef}>
                <div className='flex h-full'>
                  {items.map((item, index) => (
                    <div className='flex min-h-0 min-w-0 flex-[0_0_100%] items-center justify-center' key={index}>
                      <CarouselSlide index={index} item={item} videoRefs={videoRefs} youtubeRefs={youtubeRefs} />
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
            {/* Prev button */}
            {canScrollPrev ? (
              <motion.button
                animate={{ opacity: 1 }}
                aria-label={t('game.media.previous')}
                className='fixed top-1/2 left-[calc(1vw+0.75rem)] z-50 -translate-y-1/2 cursor-pointer rounded-full bg-black/50 p-2 text-white hover:bg-black/70'
                exit={{ opacity: 0 }}
                initial={{ opacity: 0 }}
                onClick={() => emblaApi?.scrollPrev()}
                type='button'
              >
                <span className='icon-[mdi--chevron-left] block size-6' />
              </motion.button>
            ) : null}
            {/* Next button */}
            {canScrollNext ? (
              <motion.button
                animate={{ opacity: 1 }}
                aria-label={t('game.media.next')}
                className='fixed top-1/2 right-[calc(1vw+0.75rem)] z-50 -translate-y-1/2 cursor-pointer rounded-full bg-black/50 p-2 text-white hover:bg-black/70'
                exit={{ opacity: 0 }}
                initial={{ opacity: 0 }}
                onClick={() => emblaApi?.scrollNext()}
                type='button'
              >
                <span className='icon-[mdi--chevron-right] block size-6' />
              </motion.button>
            ) : null}
            {/* Close button */}
            <motion.button
              animate={{ opacity: 1 }}
              aria-label={t('common.close')}
              ref={closeRef}
              className='fixed top-4 right-4 z-50 cursor-pointer rounded-full bg-black/50 p-2 text-white hover:bg-black/70'
              exit={{ opacity: 0 }}
              initial={{ opacity: 0 }}
              onClick={handleClose}
              type='button'
            >
              <span className='icon-[mdi--close] block size-6' />
            </motion.button>
            {keysShown ? (
              <MediaViewerKeys
                container={viewerRef}
                playable={items[currentIndex]?.type === 'video' || items[currentIndex]?.type === 'youtube'}
                several={items.length > 1}
              />
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </RadixThemePortal>
  )
}
