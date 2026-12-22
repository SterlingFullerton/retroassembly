import { createContext, useContext } from 'react'
import type { useDolphinSessionController } from './use-dolphin-session-controller.ts'

export const DolphinSessionContext = createContext<null | ReturnType<typeof useDolphinSessionController>>(null)

/** The GameCube or Wii game session around this component */
export function useDolphinSession() {
  const session = useContext(DolphinSessionContext)
  if (!session) {
    throw new Error('useDolphinSession must be used within DolphinSession')
  }
  return session
}
