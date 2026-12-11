import { Badge, Button } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSpatialNavigationPaused } from '#@/pages/library/atoms.ts'
import { isValveController } from '#@/pages/library/hooks/use-confirm-button-style.ts'
import { GamepadMapping } from './gamepad-mapping.tsx'
import { GamepadTest } from './gamepad-test.tsx'
import { GamepadTitle } from './gamepad-title.tsx'
import { usePadLevels } from './use-pad-levels.ts'

/**
 * A connected controller. Player 1's holds its buttons, to test and to change; any other holds its buttons to test, lit
 * as they're pressed to tell it apart, and the way to make it player 1.
 *
 * Player 1's controller also works the menus, so a press to try Back would leave the page. Its test stops that: while
 * it runs the controller moves nothing and changes no button, and it ends by itself a few seconds after the last press,
 * counted down, as the controller has no button left to end it with
 */
const testEndsAfter = 10

/** Counts the seconds down to the end of a test, from when the controller's last button is let go */
function TestCountdown({ onEnd }: Readonly<{ onEnd: () => void }>) {
  const { t } = useTranslation()
  const [left, setLeft] = useState(testEndsAfter)

  useEffect(() => {
    const timer = setInterval(() => setLeft((seconds) => seconds - 1), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (left <= 0) {
      onEnd()
    }
  }, [left, onEnd])

  return (
    <span className='text-sm text-(--gray-11) tabular-nums'>
      {t('gamepad.testEndsIn', { count: Math.max(left, 1) })}
    </span>
  )
}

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
  const [testing, setTesting] = useState(false)
  const [, setSpatialNavigationPaused] = useSpatialNavigationPaused()
  const endTest = useCallback(() => setTesting(false), [])
  const inUse = levels.buttons.some((level) => level > 0.1) || levels.axes.some((axis) => Math.abs(axis) > 0.3)

  useEffect(() => {
    if (!testing) {
      return
    }
    setSpatialNavigationPaused(true)
    const abortController = new AbortController()
    globalThis.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          setTesting(false)
        }
      },
      { capture: true, signal: abortController.signal },
    )
    return () => {
      abortController.abort()
      setSpatialNavigationPaused(false)
    }
  }, [testing, setSpatialNavigationPaused])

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
          <div className='mb-3 flex flex-wrap items-center gap-x-3 gap-y-2'>
            <Button
              data-test-buttons=''
              onClick={() => setTesting(!testing)}
              size='1'
              type='button'
              variant={testing ? 'solid' : 'soft'}
            >
              <span className={testing ? 'icon-[mdi--check]' : 'icon-[mdi--gesture-tap-button]'} />
              {testing ? t('common.done') : t('gamepad.testButtons')}
            </Button>
            {testing ? (
              <output className='flex min-h-10 flex-col text-sm text-(--accent-11)'>
                {t('gamepad.testing')}
                {inUse ? null : <TestCountdown onEnd={endTest} />}
              </output>
            ) : null}
          </div>
          <GamepadMapping gamepad={gamepad} levels={levels} locked={testing} />
        </>
      ) : (
        <div className='mt-3'>
          <GamepadTest gamepad={gamepad} levels={levels} />
        </div>
      )}
    </section>
  )
}
