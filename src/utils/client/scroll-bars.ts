import { isBrowser } from 'es-toolkit'

/*
 * Scroll bars (see globals.css) in Firefox, which can only colour its own bar, or thin it, and on Windows lays it over
 * what it scrolls. The window, the rows swiped sideways and the lists marked data-scroll-bar='y' hide it, and this
 * draws the same line on dots in the 10px they keep for it, draggable: the window's while the pointer is in the window,
 * and another over whichever row or list the pointer is on
 */

const gutter = 10
const thickness = 4
const shortest = 24
const scroller = ".swipe-row, [data-scroll-bar='y']"

interface Drag {
  pointer: number
  ratio: number
  scroll: number
}

interface Metrics {
  client: number
  position: number
  rect: { bottom: number; left: number; right: number; top: number }
  total: number
  vertical: boolean
}

function isWindow(element: HTMLElement) {
  return element === document.documentElement
}

function getMetrics(element: HTMLElement): Metrics {
  if (isWindow(element)) {
    return {
      client: element.clientHeight,
      position: element.scrollTop,
      rect: { bottom: innerHeight, left: 0, right: innerWidth, top: 0 },
      total: element.scrollHeight,
      vertical: true,
    }
  }
  const vertical = element.dataset.scrollBar === 'y'
  return {
    client: vertical ? element.clientHeight : element.clientWidth,
    position: vertical ? element.scrollTop : element.scrollLeft,
    rect: element.getBoundingClientRect(),
    total: vertical ? element.scrollHeight : element.scrollWidth,
    vertical,
  }
}

function canScroll(element: HTMLElement) {
  // An open dialog stops the page scrolling
  if (isWindow(element) && getComputedStyle(document.body).overflowY === 'hidden') {
    return false
  }
  const { client, total } = getMetrics(element)
  return total > client + 1
}

function createBar() {
  const track = document.createElement('div')
  const thumb = document.createElement('div')
  track.className = 'drawn-scroll-bar'
  track.setAttribute('aria-hidden', 'true')
  track.append(thumb)
  document.body.append(track)

  let target: HTMLElement | undefined
  let drag: Drag | undefined
  // A page change can take away what the bar scrolls, or leave it nothing to scroll, with no move of the pointer
  const resized = new ResizeObserver(() => measure())

  function scrollTo(position: number) {
    if (!target) {
      return
    }
    if (getMetrics(target).vertical) {
      target.scrollTop = position
    } else {
      target.scrollLeft = position
    }
  }

  /** Places the bar and its line, and returns how far what it scrolls moves for each pixel the line moves */
  function measure() {
    if (!target?.isConnected || !canScroll(target)) {
      hide()
      return 0
    }
    const { client, position, rect, total, vertical } = getMetrics(target)
    const length = vertical ? rect.bottom - rect.top : rect.right - rect.left
    const thumbLength = Math.max(shortest, (length * client) / total)
    const travel = length - thumbLength
    const offset = total > client ? (position / (total - client)) * travel : 0
    track.dataset.axis = vertical ? 'y' : 'x'
    Object.assign(track.style, {
      height: `${vertical ? length : gutter}px`,
      left: `${vertical ? rect.right - gutter : rect.left}px`,
      top: `${vertical ? rect.top : rect.bottom - gutter}px`,
      width: `${vertical ? gutter : length}px`,
    })
    Object.assign(thumb.style, {
      height: `${vertical ? thumbLength : thickness}px`,
      transform: vertical ? `translate(0, ${offset}px)` : `translate(${offset}px, 0)`,
      width: `${vertical ? thickness : thumbLength}px`,
    })
    return travel > 0 ? (total - client) / travel : 0
  }

  function show(element: HTMLElement) {
    if (!canScroll(element)) {
      hide()
      return
    }
    if (element !== target) {
      target = element
      resized.disconnect()
      resized.observe(element)
      // The window's bar takes the body's colours, as Chromium's does
      const style = getComputedStyle(isWindow(element) ? document.body : element)
      track.style.setProperty('--scrollbar-thumb', style.getPropertyValue('--scrollbar-thumb'))
      track.style.setProperty('--scrollbar-dot', style.getPropertyValue('--scrollbar-dot'))
    }
    track.dataset.shown = ''
    measure()
  }

  function hide() {
    if (drag) {
      return
    }
    target = undefined
    resized.disconnect()
    delete track.dataset.shown
  }

  thumb.addEventListener('pointerdown', (event) => {
    if (!target) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    thumb.setPointerCapture(event.pointerId)
    const { position, vertical } = getMetrics(target)
    drag = { pointer: vertical ? event.clientY : event.clientX, ratio: measure(), scroll: position }
  })
  thumb.addEventListener('pointermove', (event) => {
    if (drag && target) {
      const pointer = getMetrics(target).vertical ? event.clientY : event.clientX
      scrollTo(drag.scroll + (pointer - drag.pointer) * drag.ratio)
    }
  })
  function endDrag() {
    drag = undefined
  }
  thumb.addEventListener('pointerup', endDrag)
  thumb.addEventListener('lostpointercapture', endDrag)

  // A click on the dots pages towards it, as a browser's own bar does
  track.addEventListener('pointerdown', (event) => {
    if (!target || event.target !== track) {
      return
    }
    event.preventDefault()
    const { client, vertical } = getMetrics(target)
    const thumbRect = thumb.getBoundingClientRect()
    const before = vertical ? event.clientY < thumbRect.top : event.clientX < thumbRect.left
    target.scrollBy({ behavior: 'smooth', [vertical ? 'top' : 'left']: client * 0.8 * (before ? -1 : 1) })
  })
  // The wheel over the bar scrolls what it's on
  track.addEventListener(
    'wheel',
    (event) => {
      if (!target) {
        return
      }
      event.preventDefault()
      target.scrollBy(getMetrics(target).vertical ? { top: event.deltaY } : { left: event.deltaX || event.deltaY })
    },
    { passive: false },
  )

  return {
    contains: (element: Element) => track.contains(element),
    dragging: () => Boolean(drag),
    hide,
    measure,
    show,
  }
}

function drawBars() {
  const windowBar = createBar()
  const bar = createBar()

  document.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') {
        return
      }
      windowBar.show(document.documentElement)
      const element = event.target instanceof Element ? event.target : null
      if (bar.dragging() || (element && (bar.contains(element) || windowBar.contains(element)))) {
        return
      }
      const found = element?.closest<HTMLElement>(scroller)
      if (found) {
        bar.show(found)
      } else {
        bar.hide()
      }
    },
    { passive: true },
  )
  document.documentElement.addEventListener(
    'pointerleave',
    () => {
      windowBar.hide()
      bar.hide()
    },
    { passive: true },
  )
  function measure() {
    windowBar.measure()
    bar.measure()
  }
  document.addEventListener('scroll', measure, { capture: true, passive: true })
  addEventListener('resize', measure, { passive: true })
}

if (isBrowser() && matchMedia('(hover: hover)').matches && !CSS.supports('selector(::-webkit-scrollbar)')) {
  if (document.body) {
    drawBars()
  } else {
    document.addEventListener('DOMContentLoaded', drawBars, { once: true })
  }
}
