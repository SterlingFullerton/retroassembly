import { useSyncExternalStore } from 'react'
import { getSharing, getSharingConnection, type Sharing, subscribeSharing } from '#@/emulator/play-together-session.ts'

const notSharing: Sharing = { stage: 'idle' }

function getSharingOnServer() {
  return notSharing
}

/** What this device is sharing, if anything */
export function useSharing() {
  return useSyncExternalStore(subscribeSharing, getSharing, getSharingOnServer)
}

/** The connection to the guest of a game this device is sharing, once they've joined */
export function useSharingConnection() {
  const sharing = useSharing()
  return sharing.stage === 'connected' ? getSharingConnection() : undefined
}
