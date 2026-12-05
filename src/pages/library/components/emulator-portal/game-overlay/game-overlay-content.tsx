import { noop } from 'es-toolkit'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveConsole } from '#@/consoles/registry.ts'
import {
  finishLinkedConsoles,
  getLinkedSession,
  isLinked,
  subscribeLinked,
} from '#@/emulator/linked-ds/linked-consoles.ts'
import { getPausedBy, subscribeCountdown } from '#@/emulator/play-together-pause.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import {
  FitToWidth,
  focusPauseMenu,
  PauseMenu,
  type PauseMenuAction,
} from '#@/pages/library/components/pause-menu/pause-menu.tsx'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { useSharing } from '#@/pages/library/hooks/use-play-together.ts'
import { useRomCover } from '#@/pages/library/hooks/use-rom-cover.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { offCancel, onCancel } from '#@/pages/library/utils/spatial-navigation.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'
import { useGameOverlay } from '../hooks/use-game-overlay.ts'
import { useGameStates } from '../hooks/use-game-states.ts'
import { GameInputMessage } from './game-input-message.tsx'
import { GameOverlayPlayTogether } from './game-overlay-play-together.tsx'
import { GameOverlaySettings } from './game-overlay-settings.tsx'
import { GameStates } from './game-states.tsx'
import { KeyboardPad } from './keyboard-pad.tsx'
import { LoadExternalState } from './load-external-state.tsx'

function handleAnimationComplete(animation) {
  if (animation.opacity === 1) {
    focusPauseMenu('main')
  }
}

/** The keys the emulator answers to, and the console's controller drawn as the keys that play it */
function GameOverlayControls() {
  return (
    <>
      <div className='flex flex-wrap gap-x-4 gap-y-2 text-sm'>
        <GameInputMessage />
      </div>
      <FitToWidth>
        <KeyboardPad />
      </FitToWidth>
    </>
  )
}

/** The pause menu of a game played on this device */
export function GameOverlayContent() {
  const { t } = useTranslation()
  const notify = useNotice()
  const rom = useRom()
  if (!rom) {
    throw new Error('No rom found')
  }
  const { back, hide, isPending, open, page, setIsPending, visible } = useGameOverlay()
  const goodcodes = getRomGoodcodes(rom)
  const { data: cover } = useRomCover(rom)
  const { core, emulator, exit } = useSession()
  const { saveManualState, states } = useGameStates()
  const sharing = useSharing()
  // A guest who paused the game for everyone, said in the menu
  const pausedBy = useSyncExternalStore(subscribeCountdown, getPausedBy, () => undefined)
  const linkable = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  // Linked while friends can be on their consoles, or other consoles run all the same: once the host stops sharing
  // it's one console again, with its snapshots and its restart
  const linked =
    linkable &&
    (sharing.stage === 'starting' || sharing.stage === 'sharing' || (getLinkedSession()?.running().size ?? 0) > 0)
  const onPage = page !== 'main'

  useEffect(() => {
    const status = emulator?.getStatus()
    if (visible) {
      // Back from a page goes to the menu; from the menu it resumes the game
      onCancel(onPage ? back : hide)
    } else if (status === 'running') {
      onCancel(noop)
    } else {
      offCancel()
    }
    return offCancel
  }, [visible, emulator, hide, back, onPage])

  // A failure is the menu's to say, on the Save item
  async function save() {
    if (isPending) {
      return
    }
    setIsPending(true)
    try {
      await saveManualState()
    } finally {
      setIsPending(false)
    }
  }

  async function exitGame() {
    if (isPending) {
      return
    }
    // Under way: nothing else closes the menu or runs the game meanwhile, a friend's resume included
    setIsPending(true)
    try {
      // A linked game's friends get their consoles' last saves first, which can take a few seconds: the menu stays up
      // for it, with the exit under way, rather than leave the game on screen with nothing said
      await finishLinkedConsoles()
      await hide({ leaving: true })
      await exit({ reloadAfterExit: true })
    } finally {
      setIsPending(false)
    }
  }

  async function saveAndExit() {
    if (isPending) {
      return
    }
    setIsPending(true)
    try {
      await saveManualState()
    } catch {
      setIsPending(false)
      notify(t('emulator.snapshotFailed'))
      return
    }
    try {
      await hide({ leaving: true })
      await exit({ reloadAfterExit: true })
    } finally {
      setIsPending(false)
    }
  }

  async function restart() {
    // Restarted, the game runs at once: there's nothing left to count down to
    emulator?.restart()
    await hide({ countdown: false })
  }

  const exitActions: PauseMenuAction[] = [
    // A linked game has no snapshots: every console would have to be saved and loaded at once. Nor is one left on
    // the way out once sharing has stopped: the game page lists the snapshots of the emulator a game starts with alone,
    // and wouldn't offer it
    ...(linkable
      ? []
      : [
          {
            icon: 'icon-[mdi--content-save-move]',
            label: t('pauseMenu.saveAndExit'),
            onClick: saveAndExit,
            testId: 'pause-save-exit',
          },
        ]),
    {
      icon: 'icon-[mdi--exit-to-app]',
      // A linked game has no snapshot to leave unsaved: its own save is kept all the same
      label: linkable ? t('common.exit') : t('pauseMenu.exitWithoutSaving'),
      onClick: exitGame,
      testId: 'pause-exit-now',
    },
    // Nor a restart: the other consoles would go on where they are
    ...(linked
      ? []
      : [
          {
            apart: true,
            icon: 'icon-[mdi--restart]',
            label: t('pauseMenu.restart'),
            onClick: restart,
            testId: 'pause-restart',
          },
        ]),
  ]

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          animate={{ opacity: 1 }}
          className='game-overlay'
          exit={{ opacity: 0 }}
          initial={{ opacity: 0 }}
          onAnimationComplete={handleAnimationComplete}
          transition={{ duration: 0.15 }}
        >
          <PauseMenu
            cover={cover?.src}
            exitActions={exitActions}
            exitNote={
              sharing.stage === 'sharing' && sharing.guests.length > 0 ? t('pauseMenu.exitEndsSharing') : undefined
            }
            onBack={back}
            onOpen={open}
            onResume={hide}
            onSave={save}
            page={page}
            pages={{
              controls: <GameOverlayControls />,
              load: (
                <>
                  <GameStates />
                  <div className='flex'>
                    <LoadExternalState />
                  </div>
                </>
              ),
              settings: <GameOverlaySettings />,
              // A console with one controller has no place for a guest
              together:
                emulator && (linkable || resolveConsole(rom.platform, core).players > 1) ? (
                  <GameOverlayPlayTogether />
                ) : undefined,
            }}
            players={sharing.stage === 'sharing' && sharing.guests.length > 0 ? sharing.guests.length + 1 : undefined}
            saveCount={states.length}
            snapshots={!linked}
            snapshotsNote={linked ? t('pauseMenu.linkedNoSnapshots') : undefined}
            title={goodcodes.rom}
            pausedBy={pausedBy}
            where='device'
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
