import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useGamepads } from '#@/pages/library/hooks/use-gamepads.ts'
import { focus } from '#@/pages/library/utils/spatial-navigation.ts'
import { chooseController, Gamepad as GamepadEvents } from '#@/utils/client/gamepad.ts'
import { GamepadCard } from './gamepad-card.tsx'
import { GamepadMissing } from './gamepad-missing.tsx'

/**
 * The controllers, a card each, in the browser's order so none moves when another is made player 1. Player 1's card
 * holds its buttons; the chosen one stays listed while it's unplugged
 */
export function GamepadInputs() {
  const { t } = useTranslation()
  const { chosen, gamepad, gamepads } = useGamepads()
  const connected = (gamepads ?? []).filter((pad): pad is Gamepad => Boolean(pad?.connected))
  const chosenMissing = Boolean(chosen) && !(gamepad?.id === chosen?.id && gamepad?.mapping === chosen?.mapping)

  // The controller made player 1 here takes over the menus, so its card says so until it's used
  const [handedOver, setHandedOver] = useState(false)
  useEffect(() => GamepadEvents.onPress(() => setHandedOver(false)), [])

  // The button pressed to hand over is gone with the change; the one that hands back takes the focus, as the way to undo
  const handedFrom = useRef<number>(undefined)
  const playerOneIndex = gamepad?.index
  useEffect(() => {
    if (handedFrom.current !== undefined && handedFrom.current !== playerOneIndex) {
      focus(`[data-make-player-one="${handedFrom.current}"]`)
      handedFrom.current = undefined
    }
  }, [playerOneIndex])

  function makePlayerOne(pad: Gamepad) {
    handedFrom.current = playerOneIndex
    setHandedOver(true)
    chooseController(pad)
  }

  return (
    <div className='mt-2 flex flex-col gap-3'>
      {connected.length > 1 ? <p className='text-sm text-(--gray-11)'>{t('gamepad.playerOneHint')}</p> : null}
      {chosen && chosenMissing ? <GamepadMissing id={chosen.id} standIn={connected.length > 0} /> : null}
      {connected.map((pad) => (
        <GamepadCard
          gamepad={pad}
          handedOver={handedOver && pad.index === playerOneIndex}
          key={pad.index}
          onMakePlayerOne={() => makePlayerOne(pad)}
          playerOne={pad.index === playerOneIndex}
          shared={connected.some((other) => other.index !== pad.index && other.id === pad.id)}
        />
      ))}
      {connected.length === 0 ? (
        <div className='flex flex-col items-center justify-center gap-2 py-10 text-center opacity-50 lg:flex-row'>
          <span className='icon-[svg-spinners--180-ring] shrink-0 text-2xl' />
          <span className='lg:text-2xl'>{t('gamepad.pressAnyKey')}</span>
        </div>
      ) : null}
    </div>
  )
}
