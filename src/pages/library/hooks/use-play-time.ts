import { attemptAsync } from 'es-toolkit'
import { useEffect, useRef } from 'react'
import { client } from '#@/api/client.ts'

// How often whether the game is being played is looked at, and how much is counted before it's sent
const tickMs = 5000
const reportSeconds = 60

/**
 * Counts the time a game is played and sends it to the account's playtime each minute, and what's left when the game
 * ends or the page is left. Only time the tab is in view and `isPlaying` says so counts: a paused game, its menu open,
 * or a tab in the background adds nothing
 */
export function usePlayTime(romId: string | undefined, isPlaying: () => boolean) {
  // The timer outlives the render that set it, so it asks as things are when it fires
  const playing = useRef(isPlaying)
  useEffect(() => {
    playing.current = isPlaying
  })

  useEffect(() => {
    if (!romId) {
      return
    }
    const rom = romId
    let unsent = 0
    let last = Date.now()

    function count() {
      const now = Date.now()
      // A tick that came late, the device asleep, counts no more than two would have
      const seconds = Math.min(now - last, tickMs * 2) / 1000
      last = now
      if (document.visibilityState === 'visible' && playing.current()) {
        unsent += seconds
      }
    }

    function send({ leaving = false } = {}) {
      const seconds = Math.round(unsent)
      if (seconds < 1) {
        return
      }
      unsent = 0
      // A page being left can't wait for an answer, so its last minutes go as a beacon, which the browser sends anyway
      if (leaving) {
        const form = new FormData()
        form.set('rom', rom)
        form.set('seconds', String(seconds))
        navigator.sendBeacon(`${location.origin}/api/v1/play_time`, form)
        return
      }
      // oxlint-disable-next-line typescript/no-floating-promises -- a minute that isn't counted is no matter
      attemptAsync(() => client.play_time.$post({ form: { rom, seconds: String(seconds) } }))
    }

    const timer = setInterval(() => {
      count()
      if (unsent >= reportSeconds) {
        send()
      }
    }, tickMs)
    const controller = new AbortController()
    addEventListener(
      'pagehide',
      () => {
        count()
        send({ leaving: true })
      },
      { signal: controller.signal },
    )
    return () => {
      clearInterval(timer)
      controller.abort()
      count()
      send()
    }
  }, [romId])
}
