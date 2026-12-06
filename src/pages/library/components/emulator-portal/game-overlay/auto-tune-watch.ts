import { useEffect, useEffectEvent, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type GameTuning, getTuneSteps, judgePlay, nextTuning } from '#@/emulator/auto-tune.ts'
import { acquireFrameWatch } from '#@/emulator/perf-monitor.ts'
import { summarizeFrames } from '#@/emulator/perf.ts'
import { useEmulatorLaunched } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useGameOverlay } from '#@/pages/library/components/emulator-portal/hooks/use-game-overlay.ts'
import { useDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import {
  holdTuningForNow,
  isTuningHeldForNow,
  setPlayingTuning,
  usePlayingTuning,
  useTuneStore,
} from '#@/pages/library/hooks/use-auto-tune.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'

// Auto-tuning, as the game plays (see emulator/auto-tune.ts): every few seconds, the last stretch of play is judged,
// and a game too slow for its device takes a step down, restarted where it was with it, saying so with Undo. Nothing is
// judged while the game loads, while its menu is open, or just after a restart, when it's settling

// The game's first seconds, and the first after a restart: loading and getting its shaders ready, which aren't play
const settleFor = 20_000
// The stretch of play judged
const judgedStretch = 10_000
const judgeEvery = 5000

export function AutoTuneWatch() {
  const { t } = useTranslation()
  const notify = useNotice()
  const { core, emulator, restarting, restartInPlace } = useSession()
  const [launched] = useEmulatorLaunched()
  const rom = useRom()
  const { visible: menuOpen } = useGameOverlay()
  const { preference } = usePreference()
  const device = useDeviceSettings()
  const store = useTuneStore()
  const tuning = usePlayingTuning(core, rom?.id ?? '') ?? { level: 0 }
  const platform = rom?.platform
  // The restart as it is now: Undo is pressed after a restart, which leaves the one before on a game that's gone
  const restart = useRef(restartInPlace)
  useEffect(() => {
    restart.current = restartInPlace
  }, [restartInPlace])

  // The steps this game may take: its emulator's, less what the player set on this device, then the shader if one's on
  const platformShader = platform ? preference.emulator.platform[platform]?.shader : undefined
  const shader =
    platformShader === 'inherit' || platformShader === undefined ? preference.emulator.shader : platformShader
  const steps = getTuneSteps(core, device.core[core], shader || '')

  const judge = useEffectEvent(async (summary: ReturnType<typeof summarizeFrames>) => {
    if (!rom || restarting || menuOpen || isTuningHeldForNow(core, rom.id)) {
      return
    }
    const next = nextTuning(tuning, judgePlay(summary), { now: Date.now(), stepCount: steps.length })
    if (next === tuning) {
      return
    }
    if (next.level <= tuning.level) {
      setPlayingTuning(core, rom.id, next)
      return
    }
    const step = steps[next.level - 1]
    const before: GameTuning = tuning
    await restartInPlace(() => {
      setPlayingTuning(core, rom.id, next)
      return Promise.resolve()
    })
    notify(t(`autoTune.steps.${step.label}`), {
      action: {
        label: t('common.undo'),
        async run() {
          // Back as it was, and nothing else: no more steps while it's played this time, as the same one would be
          // taken again a moment later, but the game is tuned as ever the next time it starts
          await restart.current(() => {
            holdTuningForNow(core, rom.id)
            setPlayingTuning(core, rom.id, { ...before, probing: false, roomy: false })
            return Promise.resolve()
          })
        },
      },
      // Clear of the game's on-screen buttons
      at: 'top',
      tone: 'info',
    })
  })

  const watching = store.enabled && launched && Boolean(emulator) && !restarting
  useEffect(() => {
    if (!watching || !emulator) {
      return
    }
    const { release, watch } = acquireFrameWatch(emulator.getCanvas())
    const settledAt = performance.now() + settleFor
    const timer = setInterval(() => {
      // An emulator whose drawing can't be seen has the screen's frames counted, which say nothing of its speed
      if (!watch.exact || performance.now() < settledAt) {
        return
      }
      const samples = watch.log.latest(judgedStretch)
      const covered = (samples.at(-1)?.at ?? 0) - (samples[0]?.at ?? 0)
      if (covered < judgedStretch * 0.9) {
        return
      }
      // oxlint-disable-next-line typescript/no-floating-promises -- a step answers for its own failures
      judge(summarizeFrames(samples))
    }, judgeEvery)
    return () => {
      clearInterval(timer)
      release()
    }
  }, [watching, emulator])

  // Nothing's counted while the menu's open, and the count starts afresh after
  useEffect(() => {
    if (!watching || !emulator) {
      return
    }
    const { release, watch } = acquireFrameWatch(emulator.getCanvas())
    watch.setPaused(menuOpen)
    return release
  }, [watching, emulator, menuOpen])

  return null
}
