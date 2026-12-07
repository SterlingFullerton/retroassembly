import { atom, useAtom } from 'jotai'
import { useEffect } from 'react'

// Whether a game shows its on-screen controls: decided by how it's being played, not by the screen's size, so an iPad
// held sideways gets them though it's as wide as a small laptop. A device you mainly touch starts with them; touching
// the screen brings them in, and a key on a real keyboard puts them away, so an iPad with a keyboard case or a laptop
// with a touch screen gets whichever you're using. A connected controller hides them too (see the on-screen gamepad)

function touchIsMainPointer() {
  return globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
}

const touchControlsAtom = atom(touchIsMainPointer())

export function useTouchControls() {
  const [touchControls] = useAtom(touchControlsAtom)
  return touchControls
}

/**
 * Whether to show which keys do what: not while the page or game is being used by touch (see useTouchControls), so a
 * phone or a tablet without a keyboard never shows key hints, and one with a keyboard shows them once a key is pressed
 */
export function useKeyboardHints() {
  return !useTouchControls()
}

/** Text typed into a field, which a tablet's on-screen keyboard sends as key presses too */
function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement && (target.isContentEditable || /^(?:INPUT|SELECT|TEXTAREA)$/u.test(target.tagName))
  )
}

/** Follows which way the page or game is being used: by the library's layout, a game's overlay and the join page */
export function useFollowTouchControls() {
  const [, setTouchControls] = useAtom(touchControlsAtom)

  useEffect(() => {
    const abortController = new AbortController()
    const options = { capture: true, signal: abortController.signal }
    globalThis.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType === 'touch') {
          setTouchControls(true)
        }
      },
      options,
    )
    globalThis.addEventListener(
      'keydown',
      (event) => {
        // Only a key really pressed: the on-screen buttons send key presses of their own. Nor one typed into a field,
        // which may come from a tablet's on-screen keyboard
        if (event.isTrusted && !isTyping(event.target)) {
          setTouchControls(false)
        }
      },
      options,
    )
    return () => abortController.abort()
  }, [setTouchControls])
}
