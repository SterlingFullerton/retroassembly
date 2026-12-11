import { useEffect, useState } from 'react'
import { type PadLevels, readPadLevels } from '#@/input/gamepad-mapping.ts'

const nothing: PadLevels = { axes: [], buttons: [] }

/** How far each of a controller's buttons is pressed and its sticks are pushed right now, by the browser's numbers */
export function usePadLevels(index: number | undefined) {
  const [levels, setLevels] = useState(nothing)

  useEffect(() => {
    if (index === undefined) {
      return
    }
    const padIndex = index
    let frame = 0
    function read() {
      // A page the browser doesn't allow controllers on throws
      let gamepad: Gamepad | null | undefined
      try {
        gamepad = navigator.getGamepads?.()[padIndex]
      } catch {}
      const now = gamepad ? readPadLevels(gamepad) : nothing
      setLevels((before) => (JSON.stringify(before) === JSON.stringify(now) ? before : now))
      frame = requestAnimationFrame(read)
    }
    frame = requestAnimationFrame(read)
    return () => cancelAnimationFrame(frame)
  }, [index])

  return levels
}
