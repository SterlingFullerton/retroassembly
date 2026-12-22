import { DolphinPortal } from './dolphin/dolphin-portal.tsx'
import { EmulatorPortal } from './emulator-portal.tsx'
import { useLaunchSession } from './launch-session.ts'

/** The game's screen: RetroArch's, or that of an emulator played in a frame of its own (the Dolphin web player) */
export function GamePortal() {
  const { frame } = useLaunchSession()
  return frame ? <DolphinPortal /> : <EmulatorPortal />
}
