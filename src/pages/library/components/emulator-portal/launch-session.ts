import { createContext, useContext } from 'react'
import type { LoadingProgress } from '#@/pages/library/utils/loading-progress.ts'
import type { ChosenState } from './hooks/use-emulator.ts'

/**
 * What a game's Start and Continue buttons need of its session, whichever emulator plays it: RetroArch's, or a player
 * page of its own in a frame (the Dolphin web player)
 */
export interface LaunchSession {
  error: unknown
  /** The game is played in a frame of its own, by an emulator that isn't RetroArch's */
  frame: boolean
  isDownloading: boolean
  isPreparing: boolean
  launch: (options?: { fresh?: boolean; from?: ChosenState; withState?: boolean }) => Promise<unknown>
  loadingProgress: LoadingProgress
  prepare: () => Promise<unknown>
  startWithFriends: () => Promise<unknown>
  warmUp: () => Promise<void>
}

export const LaunchSessionContext = createContext<LaunchSession | null>(null)

/** The game session around this component, as its Start and Continue buttons need it */
export function useLaunchSession() {
  const session = useContext(LaunchSessionContext)
  if (!session) {
    throw new Error('useLaunchSession must be used within EmulatorSessionProvider')
  }
  return session
}
