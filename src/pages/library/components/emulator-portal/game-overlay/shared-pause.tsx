import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { defaultPreference } from '#@/constants/preference.ts'
import { getCountdown, getPausedBy, subscribeCountdown } from '#@/emulator/play-together-pause.ts'
import { subscribeAsks } from '#@/emulator/play-together-session.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useGameOverlay } from '../hooks/use-game-overlay.ts'

/** The seconds left before a shared game runs again, while a countdown shows (see resumeTogether) */
export function useCountdown() {
  return useSyncExternalStore(subscribeCountdown, getCountdown, () => undefined)
}

/** A number counted down in the middle of the game, the same on every screen playing it */
export function Countdown({ seconds }: Readonly<{ seconds?: number }>) {
  if (!seconds) {
    return null
  }
  return (
    <div
      aria-live='assertive'
      className='pointer-events-none fixed inset-0 z-30 flex items-center justify-center'
      data-testid='resume-countdown'
    >
      <span className='flex size-32 items-center justify-center rounded-full bg-black/60 text-7xl font-semibold text-white'>
        {seconds}
      </span>
    </div>
  )
}

/**
 * The host's side of pausing a shared game together: a guest asking to pause opens the host's menu and pauses the game
 * for everyone, when the host lets friends pause; a guest asking to resume closes a menu a guest's pause opened, and the
 * game runs after the countdown, shown here as on every guest's screen. A menu the host opened is the host's to close
 */
export function SharedPauseHost() {
  const { t } = useTranslation()
  const { hide, show, visible } = useGameOverlay()
  const { preference } = usePreference()
  const { pauseForEveryone } = preference.emulator.playTogether ?? defaultPreference.emulator.playTogether
  const seconds = useCountdown()

  const onAsk = useEffectEvent(async (ask: 'pause' | 'resume', guest?: string) => {
    if (ask === 'pause' && pauseForEveryone && !visible) {
      await show(guest ?? t('playTogether.guest'))
    } else if (ask === 'resume' && visible && getPausedBy()) {
      await hide()
    }
  })
  useEffect(() => subscribeAsks((ask, guest) => onAsk(ask, guest)), [])

  return <Countdown seconds={seconds} />
}
