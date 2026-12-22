import type { ReactNode } from 'react'
import { LaunchSessionContext } from '../launch-session.ts'
import { DolphinSessionContext } from './dolphin-session-context.ts'
import { useDolphinSessionController } from './use-dolphin-session-controller.ts'

/** One GameCube or Wii game's session, played by the Dolphin web player, for every part of its buttons and its screen */
export function DolphinSession({ children }: Readonly<{ children: ReactNode }>) {
  const session = useDolphinSessionController()
  return (
    <DolphinSessionContext.Provider value={session}>
      <LaunchSessionContext.Provider value={session.launchSession}>{children}</LaunchSessionContext.Provider>
    </DolphinSessionContext.Provider>
  )
}
