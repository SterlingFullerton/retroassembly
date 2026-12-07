import { isBrowser } from 'es-toolkit'

if (isBrowser()) {
  try {
    if (navigator.webdriver) {
      delete globalThis.showOpenFilePicker
    }
  } catch {}
}

// What a finger or the mouse is pressing is marked, so it can look pressed straight away (see globals.css). Marked here
// rather than left to :active, which phones apply late or, on iPhones and iPads, not at all
const pressable =
  "a[href], button, [role='button'], [role='tab'], [role='combobox'], [role='menuitem'], [role='option'], summary"

const heldWithoutMenu =
  "button, [role='button'], [role='tab'], [role='combobox'], [role='menuitem'], [role='option'], summary, canvas, video, [data-virtual-gamepad-button-id]"

let pressed: HTMLElement | undefined

function release() {
  if (pressed) {
    delete pressed.dataset.pressed
  }
  pressed = undefined
}

if (isBrowser()) {
  document.addEventListener(
    'pointerdown',
    (event) => {
      release()
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(pressable) : null
      // The on-screen game buttons draw their own pressed look
      if (target && !target.closest('[data-virtual-gamepad-button-id]') && !target.matches(':disabled')) {
        pressed = target
        target.dataset.pressed = ''
      }
    },
    { capture: true, passive: true },
  )
  // A finger held on a button, or on a game's picture or its on-screen buttons, opens no menu, which a phone marks
  // with a buzz as it would a right click: holding is how they're played. Links and text boxes keep theirs, and so
  // does a mouse's right click
  let byTouch = false
  document.addEventListener(
    'pointerdown',
    (event) => {
      byTouch = event.pointerType === 'touch'
    },
    { capture: true, passive: true },
  )
  document.addEventListener(
    'contextmenu',
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      if (byTouch && target?.closest(heldWithoutMenu) && !target.closest('a[href], input, textarea')) {
        event.preventDefault()
      }
    },
    { capture: true },
  )
  for (const type of ['pointerup', 'pointercancel', 'dragstart', 'scroll'] as const) {
    document.addEventListener(type, release, { capture: true, passive: true })
  }
  globalThis.addEventListener('blur', release)
}

// Whether the keyboard or a controller is moving the focus, or the mouse is, on the page's root as data-focus-by. The
// mouse moves the focus too (whatever it passes over takes it, for the controller's sake), and the browser can show
// that as keyboard focus, so the focus rings (globals.css) are drawn only while it's the keys
const navigationKeys = new Set([
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'End',
  'Home',
  'PageDown',
  'PageUp',
  'Tab',
])

/** Marks the focus as moved by the keyboard or a controller */
export function markKeyFocus() {
  document.documentElement.dataset.focusBy = 'keys'
}

if (isBrowser()) {
  document.documentElement.dataset.focusBy = 'pointer'
  document.addEventListener(
    'keydown',
    (event) => {
      if (navigationKeys.has(event.key)) {
        markKeyFocus()
      }
    },
    { capture: true, passive: true },
  )
  for (const type of ['pointerdown', 'pointermove'] as const) {
    document.addEventListener(
      type,
      (event) => {
        if (event.pointerType === 'mouse' || event.pointerType === 'pen' || type === 'pointerdown') {
          document.documentElement.dataset.focusBy = 'pointer'
        }
      },
      { capture: true, passive: true },
    )
  }
}
