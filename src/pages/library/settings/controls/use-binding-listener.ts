import { type RefObject, useEffect, useEffectEvent } from 'react'
import { useSpatialNavigationPaused } from '#@/pages/library/atoms.ts'
import { getKeyNameFromCode } from '#@/pages/library/utils/keyboard.ts'
import { Gamepad } from '#@/utils/client/gamepad.ts'

interface BindingListener {
  /** Clear and Cancel, which Tab reaches and Enter or Space press while a row waits */
  actions: RefObject<HTMLElement | null>
  listening: boolean
  /** Given the controller's next button: the row waits for a button, and the keyboard only gives up */
  onButton?: (button: number) => void
  /** Given the next key: the row waits for a key, and a controller only gives up */
  onKey?: (key: string) => void
  onStop: () => void
  /** Whether Escape is taken as the key, where it's a likely one, such as for Pause. Elsewhere Escape gives up */
  takesEscape?: boolean
}

/**
 * While a row waits to be given a key or a controller's button, the next one pressed is its: nothing else on the page
 * sees it, and the arrows and the controller don't move around meanwhile. A row waits only once it's been pressed, so
 * moving over it changes nothing
 */
export function useBindingListener({ actions, listening, onButton, onKey, onStop, takesEscape }: BindingListener) {
  const [, setSpatialNavigationPaused] = useSpatialNavigationPaused()

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Tab') {
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && actions.current?.contains(document.activeElement)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape' && !(onKey && takesEscape)) {
      onStop()
      return
    }
    const key = getKeyNameFromCode(event.code)
    if (onKey && key) {
      onKey(key)
    }
  })

  const handleGamepadPress = useEffectEvent(({ button }: { button: number }) => {
    if (onButton) {
      onButton(button)
    } else {
      onStop()
    }
  })

  useEffect(() => {
    if (!listening) {
      return
    }
    setSpatialNavigationPaused(true)
    const abortController = new AbortController()
    globalThis.addEventListener('keydown', handleKeyDown, { capture: true, signal: abortController.signal })
    const offPress = Gamepad.onPress(handleGamepadPress)
    return () => {
      abortController.abort()
      offPress()
      setSpatialNavigationPaused(false)
    }
  }, [listening, setSpatialNavigationPaused])
}
