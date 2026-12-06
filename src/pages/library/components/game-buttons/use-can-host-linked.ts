import { noop } from 'es-toolkit'
import { useSyncExternalStore } from 'react'
import { getLinkedKind } from '#@/emulator/linked-ds/kinds.ts'
import { canHostLinked } from '#@/emulator/linked-ds/origins.ts'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { useConsoleOrigins } from '../emulator-portal/hooks/use-linked-plan.ts'

// The processor count and pointer don't change while a page is open
function subscribeNever() {
  return noop
}

function getProcessors() {
  return globalThis.navigator?.hardwareConcurrency ?? 0
}

function getFinePointer() {
  return globalThis.matchMedia?.('(pointer: fine)').matches ?? false
}

/**
 * Whether Play with friends is offered for a game of `platform`: a DS or Game Boy game, where the server has origins for the
 * other consoles and this device is a computer that can run them all
 */
export function useCanHostLinked(platform: string) {
  const { isLikelyDesktop } = useGlobalLoaderData()
  const origins = useConsoleOrigins()
  const processors = useSyncExternalStore(subscribeNever, getProcessors, () => 0)
  const finePointer = useSyncExternalStore(subscribeNever, getFinePointer, () => false)
  return (
    Boolean(getLinkedKind(platform)) &&
    origins.length > 0 &&
    canHostLinked({ finePointer, mobile: !isLikelyDesktop, processors })
  )
}
