import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Which edges of a sideways-scrolling row still have cards beyond them. Spread the returned props onto the scroller
 * and put the `scroll-fade` utility on it: the row fades whichever edges have more row past them, so a card cut at
 * the fold reads as "keep scrolling" rather than a card the page failed to draw, while an edge with nothing beyond
 * it stays crisp and the last card is never faded.
 */
export function useScrollFade<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [fade, setFade] = useState({ end: false, start: false })

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) {
      return
    }
    const max = el.scrollWidth - el.clientWidth
    const start = el.scrollLeft > 1
    const end = el.scrollLeft < max - 1
    setFade((old) => (old.start === start && old.end === end ? old : { end, start }))
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) {
      return
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    // The row's own box changes with the window; its children change as covers and cards load in
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of el.children) {
      observer.observe(child)
    }
    return () => {
      el.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [measure])

  // Covers children remounting between the effect's runs, which the observer above wouldn't see
  useEffect(measure)

  return {
    'data-fade-end': fade.end ? '' : undefined,
    'data-fade-start': fade.start ? '' : undefined,
    ref,
  }
}
