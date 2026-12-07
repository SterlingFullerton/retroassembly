import { type CSSProperties, useCallback } from 'react'
import { useFocusIndicatorStyle } from '../atoms.ts'
import { isNavigable } from '../utils/spatial-navigation.ts'

type Placement = 'fixed' | 'page' | 'sticky'

// Where the focused element sits decides how the indicator keeps up with scrolling. On the page, the indicator is placed
// on the page too and scrolls along by itself. In a fixed box, such as the sidebar or a game's menu, it's fixed as well.
// A sticky box moves with the page only part of the way, so it's measured again as the page scrolls
let placement: Placement = 'page'
let frame = 0
let choosing: MutationObserver | undefined

function getPlacement(element: Element): Placement {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const { position } = getComputedStyle(node)
    if (position === 'fixed') {
      return 'fixed'
    }
    if (position === 'sticky') {
      return 'sticky'
    }
  }
  return 'page'
}

function getCorners(element: Element) {
  const { borderBottomLeftRadius, borderBottomRightRadius, borderTopLeftRadius, borderTopRightRadius } =
    getComputedStyle(element)
  const corners = [borderTopLeftRadius, borderTopRightRadius, borderBottomRightRadius, borderBottomLeftRadius]
  return corners.some((corner) => corner !== '0px') ? corners.join(' ') : undefined
}

/**
 * The corners the indicator takes, so it has the shape of what it's around: the element's own, or those of what fills
 * it, such as the Radix button inside Continue. A tile with a picture and a title, like a game or a snapshot, takes the
 * picture's. Otherwise the small corners of a control
 */
function getFocusCorners(box: Element, rect: DOMRect) {
  let level: Element[] = [box]
  for (let depth = 0; depth < 4 && level.length > 0; depth += 1) {
    for (const element of level) {
      const inner = element.getBoundingClientRect()
      const fills = Math.abs(inner.width - rect.width) <= 2 && Math.abs(inner.height - rect.height) <= 2
      const corners = fills ? getCorners(element) : undefined
      if (corners) {
        return corners
      }
    }
    const next: Element[] = []
    for (const element of level) {
      next.push(...element.children)
    }
    level = next
  }
  const picture = box.querySelector('img, video')
  return (picture && getCorners(picture)) || 'var(--radius-2)'
}

// What's solid red takes a ring in the text colour with a small gap rather than the red box, as the page's own ring does
// (globals.css). Continue and Start are a clear button around a solid face
const solid = ".rt-variant-solid, [data-focus-solid], .rt-RadioCardsItem[data-state='checked']"
const solidGap = 4

function getSolidRing(box: Element) {
  const face = box.matches(solid) ? box : box.querySelector(':scope > .rt-variant-solid')
  return face ? getComputedStyle(face).getPropertyValue('--solid-focus').trim() || undefined : undefined
}

function prefersReducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

// `follow` keeps up with something scrolling under it, with only a brief easing, so it doesn't trail behind
function syncFocusStyle(setStyle: (style: CSSProperties) => void, transition: 'follow' | boolean) {
  choosing?.disconnect()
  const { activeElement } = document
  if (!isNavigable(activeElement)) {
    setStyle({})
    return
  }
  // A control inside a larger one, such as the volume slider in its row, can have the indicator drawn around that
  const box = (activeElement.dataset.snFocusParent && activeElement.parentElement) || activeElement
  const rect = box.getBoundingClientRect()
  const solidRing = getSolidRing(box)
  const gap = solidRing ? solidGap : 0
  const corners = getFocusCorners(box, rect)
  const height = rect.height + gap * 2
  const width = rect.width + gap * 2
  placement = getPlacement(box)
  const onPage = placement !== 'fixed'
  const x = rect.left - gap + (onPage ? scrollX : 0)
  const y = rect.top - gap + (onPage ? scrollY : 0)
  const style: CSSProperties = {
    borderRadius: gap
      ? corners
          .split(' ')
          .map((corner) => `calc(${corner} + ${gap}px)`)
          .join(' ')
      : corners,
    height,
    left: 0,
    position: onPage ? 'absolute' : 'fixed',
    top: 0,
    // Moved by transform, which the browser animates without laying out the page on every frame
    transform: `translate(${x}px, ${y}px)`,
    transition:
      transition && !prefersReducedMotion()
        ? ['transform', 'width', 'height', 'border-radius']
            .map((property) => `${property} ${transition === 'follow' ? '60ms linear' : '150ms ease-out'}`)
            .join(', ')
        : 'none',
    width,
    // Its line drawn inside the box, leaving the gap clear
    ...(solidRing && { backgroundColor: 'transparent', boxShadow: `inset 0 0 0 2px ${solidRing}` }),
  }
  try {
    const customStyle = activeElement.dataset.snFocusStyle
    if (customStyle) {
      Object.assign(style, JSON.parse(customStyle))
    }
  } catch {}
  setStyle(style)
  // The arrow keys focus a radio card before it's chosen (once the setting saves), and a chosen card is solid: look
  // again then
  if (!solidRing && box.matches('[role=radio]')) {
    choosing = new MutationObserver(() => syncFocusStyle(setStyle, transition))
    choosing.observe(box, { attributeFilter: ['data-state'] })
  }
}

export function useFocusIndicator() {
  const [focusIndicatorStyle, setFocusIndicatorStyle] = useFocusIndicatorStyle()

  const syncStyle = useCallback(
    ({ transition = true }: { transition?: 'follow' | boolean } = {}) => {
      syncFocusStyle(setFocusIndicatorStyle, transition)
    },
    [setFocusIndicatorStyle],
  )

  // Once a frame at most. A row scrolling sideways moves its games under the indicator, which follows them closely. The
  // page scrolling needs nothing unless the focus is in a sticky box
  const syncAfterScroll = useCallback(
    (target: EventTarget | null) => {
      const pageScrolled = target === document || target === document.documentElement
      if (pageScrolled && placement !== 'sticky') {
        return
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => syncStyle({ transition: pageScrolled ? false : 'follow' }))
    },
    [syncStyle],
  )

  return { style: focusIndicatorStyle, syncAfterScroll, syncStyle }
}
