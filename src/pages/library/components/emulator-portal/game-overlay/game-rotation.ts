import { useEffect } from 'react'
import { rotateGame } from '#@/emulator/rotate-game.ts'
import { useEmulatorLaunched } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useGameRotation } from '#@/pages/library/hooks/use-game-rotation.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'

/** Turns the game's picture as it's set for this game on this device, for as long as the game runs (see rotateGame) */
export function GameRotation() {
  const [launched] = useEmulatorLaunched()
  const { emulator } = useSession()
  const rom = useRom()
  const [rotation] = useGameRotation(rom?.id)

  useEffect(() => {
    const canvas = launched ? emulator?.getCanvas() : undefined
    if (!canvas || rotation === 'none') {
      return
    }
    return rotateGame(canvas, rotation)
  }, [launched, emulator, rotation])

  return null
}
