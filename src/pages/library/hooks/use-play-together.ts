import { useSyncExternalStore } from 'react'
import { getSharing, getSharingConnections, type Sharing, subscribeSharing } from '#@/emulator/play-together-session.ts'

const notSharing: Sharing = { stage: 'idle' }

function getSharingOnServer() {
  return notSharing
}

/** What this device is sharing, if anything */
export function useSharing() {
  return useSyncExternalStore(subscribeSharing, getSharing, getSharingOnServer)
}

/**
 * The connection to the first guest of a game this device is sharing, once one has joined: each guest is sent the same
 * picture, so one tells how it's travelling
 */
export function useSharingConnection() {
  const sharing = useSharing()
  return sharing.stage === 'sharing' ? getSharingConnections()[0] : undefined
}
