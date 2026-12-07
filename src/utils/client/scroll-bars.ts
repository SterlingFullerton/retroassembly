import { isBrowser } from 'es-toolkit'

/*
 * Scroll bars (see globals.css) in Firefox, which can only colour its own bar, or thin it, and on Windows lays it over
 * what it scrolls. The rows swiped sideways and the lists marked data-scroll-bar='y' hide it, and this draws the same
 * line on dots in the 10px they keep for it: one bar, over whichever of them the pointer is on, and draggable
 */

const gutter = 10
const thickness = 4
const shortest = 24
const scroller = ".swipe-row, [data-scroll-bar='y']"

interface Drag {
  pointer: number
  scroll: number
  ratio: number
}

function drawBars() {
  const track = document.createElement('div')
  const thumb = document.createElement('div')
  track.className = 'drawn-scroll-bar'
  track.setAttribute('aria-hidden', 'true')
  track.append(thumb)
  document.body.append(track)

  let target: HTMLElement | undefined
  let drag: Drag | undefined

  function vertical() {
    return target?.dataset.scrollBar === 'y'
  }

  function measure() {
    if (!target?.isConnected) {
      return
    }
    const y = vertical()
    const rect = target.getBoundingClientRect()
    const client = y ? target.clientHeight : target.clientWidth
    const total = y ? target.scrollHeight : target.scrollWidth
    const position = y ? target.scrollTop : target.scrollLeft
    const length = y ? rect.height : rect.width
    const thumbLength = Math.max(shortest, (length * client) / total)
    const travel = length - thumbLength
    const offset = total > client ? (position / (total - client)) * travel : 0
    track.dataset.axis = y ? 'y' : 'x'
    Object.assign(track.style, {
      height: `${y ? rect.height : gutter}px`,
      left: `${y ? rect.right - gutter : rect.left}px`,
      top: `${y ? rect.top : rect.bottom - gutter}px`,
      width: `${y ? gutter : rect.width}px`,
    })
    Object.assign(thumb.style, {
      height: `${y ? thumbLength : thickness}px`,
      transform: y ? `translate(0, ${offset}px)` : `translate(${offset}px, 0)`,
      width: `${y ? thickness : thumbLength}px`,
    })
    return travel > 0 ? (total - client) / travel : 0
  }

  function show(element: HTMLElement) {
    const overflows =
      element.dataset.scrollBar === 'y'
        ? element.scrollHeight > element.clientHeight + 1
        : element.scrollWidth > element.clientWidth + 1
    if (!overflows) {
      hide()
      return
    }
    if (element !== target) {
      target = element
      const style = getComputedStyle(element)
      track.style.setProperty('--scrollbar-thumb', style.getPropertyValue('--scrollbar-thumb'))
      track.style.setProperty('--scrollbar-dot', style.getPropertyValue('--scrollbar-dot'))
    }
    measure()
    track.dataset.shown = ''
  }

  function hide() {
    target = undefined
    delete track.dataset.shown
  }

  document.addEventListener(
    'pointermove',
    (event) => {
      if (drag || event.pointerType === 'touch') {
        return
      }
      const element = event.target instanceof Element ? event.target : null
      if (element && track.contains(element)) {
        return
      }
      const found = element?.closest<HTMLElement>(scroller)
      if (found) {
        show(found)
      } else {
        hide()
      }
    },
    { passive: true },
  )
  document.addEventListener('pointerleave', () => drag || hide(), { passive: true })
  document.addEventListener('scroll', () => measure(), { capture: true, passive: true })
  addEventListener('resize', () => measure(), { passive: true })

  thumb.addEventListener('pointerdown', (event) => {
    if (!target) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    thumb.setPointerCapture(event.pointerId)
    const y = vertical()
    drag = {
      pointer: y ? event.clientY : event.clientX,
      ratio: measure() ?? 0,
      scroll: y ? target.scrollTop : target.scrollLeft,
    }
    track.dataset.dragging = ''
  })
  thumb.addEventListener('pointermove', (event) => {
    if (!drag || !target) {
      return
    }
    const y = vertical()
    const moved = ((y ? event.clientY : event.clientX) - drag.pointer) * drag.ratio
    if (y) {
      target.scrollTop = drag.scroll + moved
    } else {
      target.scrollLeft = drag.scroll + moved
    }
  })
  function endDrag() {
    drag = undefined
    delete track.dataset.dragging
  }
  thumb.addEventListener('pointerup', endDrag)
  thumb.addEventListener('lostpointercapture', endDrag)

  // A click on the dots pages towards it, as a browser's own bar does
  track.addEventListener('pointerdown', (event) => {
    if (!target || event.target !== track) {
      return
    }
    event.preventDefault()
    const y = vertical()
    const thumbRect = thumb.getBoundingClientRect()
    const before = y ? event.clientY < thumbRect.top : event.clientX < thumbRect.left
    const page = (y ? target.clientHeight : target.clientWidth) * 0.8 * (before ? -1 : 1)
    target.scrollBy({ behavior: 'smooth', [y ? 'top' : 'left']: page })
  })
  // The wheel over the bar scrolls what it's on
  track.addEventListener(
    'wheel',
    (event) => {
      if (!target) {
        return
      }
      event.preventDefault()
      const delta = event.deltaX || event.deltaY
      target.scrollBy(vertical() ? { top: event.deltaY } : { left: delta })
    },
    { passive: false },
  )
}

if (isBrowser() && matchMedia('(hover: hover)').matches && !CSS.supports('selector(::-webkit-scrollbar)')) {
  if (document.body) {
    drawBars()
  } else {
    document.addEventListener('DOMContentLoaded', drawBars, { once: true })
  }
}
