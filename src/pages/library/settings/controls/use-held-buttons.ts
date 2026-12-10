import { useEffect, useState } from 'react'

/** Which of a controller's buttons are held right now, by the browser's number for each */
export function useHeldButtons(index: number | undefined) {
  const [held, setHeld] = useState<boolean[]>([])

  useEffect(() => {
    if (index === undefined) {
      return
    }
    let frame = 0
    function read() {
      // A page the browser doesn't allow controllers on throws
      let gamepad: Gamepad | null | undefined
      try {
        gamepad = navigator.getGamepads?.()[index as number]
      } catch {}
      const now = gamepad ? gamepad.buttons.map((button) => button.pressed) : []
      setHeld((before) => (before.join(',') === now.join(',') ? before : now))
      frame = requestAnimationFrame(read)
    }
    frame = requestAnimationFrame(read)
    return () => cancelAnimationFrame(frame)
  }, [index])

  return held
}
