import { attemptAsync } from 'es-toolkit'
import { useEffect, useRef } from 'react'
import { readShaderCache } from '#@/emulator/adapter.ts'
import { isLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import { pauseTogether, resumeTogether } from '#@/emulator/play-together-pause.ts'
import { saveQueue } from '#@/emulator/save-queue.ts'
import { captureState } from '#@/emulator/saves.ts'
import { keepShaderCache } from '#@/emulator/shader-cache.ts'
import { useEmulatorLaunched, useShowGameOverlayContent } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { useGameOverlay } from './use-game-overlay.ts'
import { useGameStates } from './use-game-states.ts'

interface SavedState {
  state: Blob
  thumbnail: Blob
}

// Mobile browsers often unload a page soon after you switch to another app, which loses the game. When the page is
// hidden, pause the game and save it, first in the browser and then to the server, and resume it if the page comes back.
// With "Pause when you leave the game" on, leaving opens the pause menu instead, and the game waits there: another window
// taking the focus counts as leaving too
export function useSaveOnHide() {
  const { core, currentDisc, emulator, launchProfile, machineOptions } = useSession()
  const rom = useRom()
  const [launched] = useEmulatorLaunched()
  const { reloadAutoStates } = useGameStates()
  const { preference } = usePreference()
  const { pauseOnLeave } = preference.emulator
  const { show } = useGameOverlay()
  // Read when the player leaves, not when the listeners were added
  const showRef = useRef(show)
  useEffect(() => {
    showRef.current = show
  })
  // The pause menu, opened since: the game then stays paused behind it
  const [menuShown] = useShowGameOverlayContent()
  const menuShownRef = useRef(menuShown)
  useEffect(() => {
    menuShownRef.current = menuShown
  }, [menuShown])

  useEffect(() => {
    if (!launched || !emulator || !core || !rom) {
      return
    }

    let pausedOnHide = false
    let capturing: Promise<SavedState> | undefined

    // A save that fails to upload stays in the browser and is uploaded the next time the library opens
    async function persistQuietly(capturing: Promise<SavedState>) {
      if (!core || !rom) {
        return
      }
      try {
        await saveQueue.save({
          core,
          coreOptions: machineOptions,
          disc: currentDisc,
          rom: rom.id,
          type: 'auto',
          ...(await capturing),
        })
        await reloadAutoStates()
      } catch {}
    }

    // Snapshots the paused game, in the background: a linked game has none, since every console would have to be saved
    // at once
    function snapshot() {
      if (!emulator || isLinked()) {
        return
      }
      // Started at once: the part that can finish before the page is gone runs before this returns
      capturing = captureState(emulator, { canvasThumbnail: launchProfile.canvasThumbnail, immediate: true })
      // Uploaded in the background: the game needn't wait for the network once it's shown again
      // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
      persistQuietly(capturing)
    }

    // Leaving with the setting on: the game is paused and snapshotted, as on hiding, then the pause menu opens, for
    // everyone playing along, and the game waits there. Snapshotted first: with the menu open it can't be. Switching
    // tabs takes the focus from the window before it hides the page, so this is the one snapshot either way
    async function leave() {
      if (emulator?.getStatus() !== 'running') {
        return
      }
      emulator.pause()
      pauseTogether()
      snapshot()
      await attemptAsync(async () => await capturing)
      await showRef.current()
    }

    // Another window took the focus. Asked once the focus has settled: clicking into a linked console's frame blurs the
    // window too, but the focus is still in the page
    function handleBlur() {
      setTimeout(() => {
        if (!document.hasFocus() && document.visibilityState === 'visible') {
          // oxlint-disable-next-line typescript/no-floating-promises -- the menu answers for itself
          leave()
        }
      }, 0)
    }

    async function handleVisibilityChange() {
      if (!emulator) {
        return
      }
      if (document.visibilityState === 'hidden') {
        // The record of the shaders the game has used, for the next start: the page may be closed before any exit
        if (launchProfile.shaderCache) {
          keepShaderCache(rom.fileId, readShaderCache(emulator, launchProfile.shaderCache))
        }
        // Leave the game alone when it is already paused, for example with the menu open
        if (emulator.getStatus() !== 'running') {
          return
        }
        if (pauseOnLeave) {
          // Not waited for: it pauses and starts the snapshot at once, before the page is gone
          // oxlint-disable-next-line typescript/no-floating-promises -- the menu answers for itself
          leave()
          return
        }
        emulator.pause()
        pausedOnHide = true
        // Anyone playing along is told, rather than left with a still picture
        pauseTogether()
        snapshot()
        return
      }
      if (pausedOnHide) {
        pausedOnHide = false
        // The game resumes once its state is taken, usually long before the page is shown again
        await attemptAsync(async () => await capturing)
        if (emulator.getStatus() === 'paused' && !menuShownRef.current) {
          await resumeTogether(() => emulator.resume(), 0)
        }
      }
    }

    // In the capture phase on window this runs before the emulator's own listener on document, which stops it once the
    // page is hidden
    globalThis.addEventListener('visibilitychange', handleVisibilityChange, { capture: true })
    if (pauseOnLeave) {
      globalThis.addEventListener('blur', handleBlur)
    }
    return () => {
      globalThis.removeEventListener('visibilitychange', handleVisibilityChange, { capture: true })
      globalThis.removeEventListener('blur', handleBlur)
    }
  }, [launched, emulator, core, rom, reloadAutoStates, launchProfile, currentDisc, machineOptions, pauseOnLeave])
}
