import { Badge, Button } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { isValveController } from '#@/pages/library/hooks/use-confirm-button-style.ts'
import { GamepadLiveButtons } from './gamepad-live-buttons.tsx'
import { GamepadMapping } from './gamepad-mapping.tsx'
import { GamepadSticks } from './gamepad-sticks.tsx'
import { GamepadTitle } from './gamepad-title.tsx'
import { usePadLevels } from './use-pad-levels.ts'

/**
 * A connected controller. Player 1's holds its buttons, to test and to change; any other holds its buttons to test, lit
 * as they're pressed to tell it apart, and the way to make it player 1
 */
export function GamepadCard({
  gamepad,
  handedOver = false,
  onMakePlayerOne,
  playerOne,
  shared = false,
}: Readonly<{
  gamepad: Gamepad
  /** Just made player 1: said, as the controller that chose it no longer works the menus */
  handedOver?: boolean
  onMakePlayerOne: () => void
  playerOne: boolean
  /** Another connected controller is the same model, and so has the same buttons set */
  shared?: boolean
}>) {
  const { t } = useTranslation()
  const levels = usePadLevels(gamepad.index)
  const standard = gamepad.mapping === 'standard'

  return (
    <section
      className={clsx('rounded-md border p-4', playerOne ? 'border-(--accent-8)' : 'border-(--gray-6)')}
      data-gamepad={gamepad.index}
      data-sn-section=''
    >
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-2'>
        <h3 className='flex min-w-0 flex-wrap items-baseline gap-x-2 font-semibold'>
          <GamepadTitle id={gamepad.id} />
        </h3>
        {playerOne ? (
          <Badge size='2'>{t('gamepad.playerOneBadge')}</Badge>
        ) : (
          <Button data-make-player-one={gamepad.index} onClick={onMakePlayerOne} size='1' type='button' variant='soft'>
            {t('gamepad.makePlayerOne')}
          </Button>
        )}
      </div>

      {playerOne ? (
        <>
          {handedOver ? (
            <output className='mt-2 block text-sm text-(--accent-11)'>{t('gamepad.handedOver')}</output>
          ) : null}
          <p className='mt-2 mb-3 text-sm text-(--gray-11)'>
            {isValveController(gamepad) ? `${t('gamepad.valveDetected')} ` : null}
            {t('gamepad.liveCheck')}
            {shared ? ` ${t('gamepad.sameModelShares')}` : null}
          </p>
          <GamepadMapping gamepad={gamepad} levels={levels} />
        </>
      ) : (
        <div className='mt-3 flex flex-wrap items-center gap-x-6 gap-y-3'>
          <GamepadLiveButtons
            buttons={gamepad.buttons.map((_, button) => button)}
            levels={levels.buttons}
            standard={standard}
          />
          {levels.axes.length > 1 ? <GamepadSticks axes={levels.axes} standard={standard} /> : null}
        </div>
      )}
    </section>
  )
}
