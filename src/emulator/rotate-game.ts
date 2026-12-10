import { noop } from 'es-toolkit'

// Turning the game's picture a quarter turn, for DS games held on their side like a book (Brain Age and the like). The
// page turns the canvas: RetroArch's own rotation leaves the touchscreen's taps where the picture was, and so would
// turning it here, were each tap on the game not turned back the same way before RetroArch reads it. RetroArch reads a
// tap as how far it is into the canvas's box (clientX less its getBoundingClientRect's left), so the canvas reports the
// box it would have upright, and each tap on it is moved to where it falls in that box

/** How the picture is turned: not, a quarter turn to the left (anticlockwise), or to the right */
export type GameRotation = 'left' | 'none' | 'right'

const degreesOf: Record<GameRotation, number> = { left: -90, none: 0, right: 90 }

/**
 * Where a point on the screen falls on the upright picture: `point` turned back by `degrees` about `center`. The
 * picture is drawn turned `degrees` clockwise about its centre, so a point on it is turned back the other way
 */
export function unturnPoint(point: { x: number; y: number }, center: { x: number; y: number }, degrees: number) {
  const radians = (degrees * Math.PI) / 180
  const cos = Math.round(Math.cos(radians) * 1e9) / 1e9
  const sin = Math.round(Math.sin(radians) * 1e9) / 1e9
  const dx = point.x - center.x
  const dy = point.y - center.y
  return { x: center.x + cos * dx + sin * dy, y: center.y - sin * dx + cos * dy }
}

/**
 * Where a point on the screen falls on a picture turned by `rotation`, as shares of the upright picture from its top
 * left. `box` is the turned picture's place on the screen: a quarter turn swaps its width and height about its centre
 */
export function shareOfTurned(
  point: { x: number; y: number },
  box: { height: number; left: number; top: number; width: number },
  rotation: GameRotation,
) {
  const sideways = rotation !== 'none'
  const width = sideways ? box.height : box.width
  const height = sideways ? box.width : box.height
  const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  const upright = unturnPoint(point, center, degreesOf[rotation])
  return {
    x: (upright.x - (center.x - width / 2)) / width,
    y: (upright.y - (center.y - height / 2)) / height,
  }
}

const pointerEvents = [
  'mousedown',
  'mousemove',
  'mouseup',
  'click',
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
]

/** Sets an object's coordinates to `x` and `y`, over the ones the browser gave it */
function moveTo(target: object, x: number, y: number) {
  Object.defineProperty(target, 'clientX', { configurable: true, value: x })
  Object.defineProperty(target, 'clientY', { configurable: true, value: y })
}

const turnedStyleId = 'retroassembly-turned-game'

/** The style sheet that turns a canvas marked data-turned, added once */
function addTurnedStyle() {
  if (document.querySelector(`#${turnedStyleId}`)) {
    return
  }
  const style = document.createElement('style')
  style.id = turnedStyleId
  style.textContent = `
    canvas[data-turned] {
      width: 100vh !important;
      height: 100vw !important;
      left: calc(50vw - 50vh) !important;
      top: calc(50vh - 50vw) !important;
    }
    canvas[data-turned='left'] { transform: rotate(-90deg) !important; }
    canvas[data-turned='right'] { transform: rotate(90deg) !important; }
  `
  document.head.append(style)
}

/**
 * Turns the game on `canvas` by `rotation`, fitted to the screen once turned, with its taps turned back. Returns a
 * function that puts it upright again
 */
export function rotateGame(canvas: HTMLCanvasElement, rotation: GameRotation) {
  const degrees = degreesOf[rotation]
  if (!degrees) {
    return noop
  }
  // Sized as the screen is turned, then turned about its centre to fill it. Set by a style sheet over the canvas's own
  // size, which Emscripten takes away and sets again as it sizes the picture
  addTurnedStyle()
  canvas.dataset.turned = rotation

  // The box the canvas would have upright, about the same centre: what RetroArch measures taps against
  const measure = canvas.getBoundingClientRect.bind(canvas)
  function centerOf() {
    const turned = measure()
    return { x: turned.left + turned.width / 2, y: turned.top + turned.height / 2 }
  }
  Object.defineProperty(canvas, 'getBoundingClientRect', {
    configurable: true,
    value() {
      const center = centerOf()
      const width = canvas.offsetWidth
      const height = canvas.offsetHeight
      return DOMRect.fromRect({ height, width, x: center.x - width / 2, y: center.y - height / 2 })
    },
  })

  // Each tap on the game, turned back before RetroArch's own listeners, which are on the canvas, read it
  function unturn(event: Event) {
    if (event.target !== canvas) {
      return
    }
    const center = centerOf()
    if (event instanceof MouseEvent) {
      const { x, y } = unturnPoint({ x: event.clientX, y: event.clientY }, center, degrees)
      moveTo(event, x, y)
      return
    }
    if (typeof TouchEvent === 'function' && event instanceof TouchEvent) {
      const touches = new Set([...event.touches, ...event.changedTouches, ...event.targetTouches])
      for (const touch of touches) {
        const { x, y } = unturnPoint({ x: touch.clientX, y: touch.clientY }, center, degrees)
        moveTo(touch, x, y)
      }
    }
  }

  const abortController = new AbortController()
  const { signal } = abortController
  for (const type of pointerEvents) {
    globalThis.addEventListener(type, unturn, { capture: true, signal })
  }
  // RetroArch sizes its picture by the canvas's box: told it changed
  globalThis.dispatchEvent(new Event('resize'))

  return () => {
    abortController.abort()
    Reflect.deleteProperty(canvas, 'getBoundingClientRect')
    delete canvas.dataset.turned
    globalThis.dispatchEvent(new Event('resize'))
  }
}
