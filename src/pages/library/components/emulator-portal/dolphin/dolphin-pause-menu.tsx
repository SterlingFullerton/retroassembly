import { delay } from 'es-toolkit'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import { GameInputMessageItem } from '#@/pages/library/components/emulator-portal/game-overlay/game-input-message-item.tsx'
import {
  FullscreenSwitch,
  MenuSettings,
  MenuSwitch,
  menuSettingsPage,
  useExitActions,
} from '#@/pages/library/components/pause-menu/menu-parts.tsx'
import { focusPauseMenu, PauseMenu, type PauseMenuPage } from '#@/pages/library/components/pause-menu/pause-menu.tsx'
import { useKeyboardMapping } from '#@/pages/library/hooks/use-keyboard-mapping.ts'
import { useRomCover } from '#@/pages/library/hooks/use-rom-cover.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { offCancel, onCancel } from '#@/pages/library/utils/spatial-navigation.ts'
import { inFullscreen, onFullscreenChange, toggleFullscreen } from '#@/utils/client/fullscreen.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'
import { useDolphinSession } from './dolphin-session-context.ts'
import { DolphinStates } from './dolphin-states.tsx'
import { WiiExtensionChoice } from './wii-extension-choice.tsx'

// The pause menu of a GameCube or Wii game: the same menu as every game's, with what the Dolphin player has. Its
// snapshots are the player's own, kept with the game's others; it has no shaders, emulator options, rewind or playing
// together, so the menu offers none

/** The menu's pages, opened and left as every game's are: Back goes back from a page, and closes the menu from the menu */
function useMenuPages(onClose: () => void) {
  const [page, setPage] = useState<PauseMenuPage>('main')

  async function open(next: Exclude<PauseMenuPage, 'main'>) {
    setPage(next)
    await delay(0)
    focusPauseMenu(next)
  }

  async function back() {
    const from = page
    setPage('main')
    await delay(0)
    focusPauseMenu('main', from)
  }

  useEffect(() => {
    onCancel(page === 'main' ? onClose : back)
    return offCancel
  })

  return { back, open, page }
}

/** The keys: the pause key here, the game's own in the player (its keyboard, and controllers as the console's) */
function DolphinControls() {
  const { t } = useTranslation()
  const keyboard = useKeyboardMapping()
  const rom = useRom()
  return (
    <div className='flex flex-col gap-3 text-sm'>
      <div className='flex flex-wrap gap-x-4 gap-y-2'>
        <GameInputMessageItem keyNames={[keyboard.$pause]}>{t('emulator.pause')}</GameInputMessageItem>
      </div>
      <p className='text-white/80'>{t('dolphin.controls')}</p>
      {rom.platform === 'wii' ? <WiiExtensionChoice romId={rom.id} title={getRomGoodcodes(rom).rom} /> : null}
    </div>
  )
}

function PageFullscreen() {
  const fullscreen = useSyncExternalStore(onFullscreenChange, inFullscreen, () => false)
  return <FullscreenSwitch fullscreen={fullscreen} onToggle={toggleFullscreen} testId='dolphin-fullscreen' />
}

export function DolphinPauseMenu({
  onClose,
  onExit,
  onSave,
}: Readonly<{ onClose: () => Promise<void>; onExit: () => Promise<void>; onSave: () => Promise<void> }>) {
  const { t } = useTranslation()
  const rom = useRom()
  const { data: cover } = useRomCover(rom)
  const { loadSnapshot, setSpeedLimit, speedLimit, stats } = useDolphinSession()
  const { back, open, page } = useMenuPages(onClose)
  const [busy, setBusy] = useState(false)
  const { data: states, mutate: reloadStates } = useSWR(
    { endpoint: '/api/v1/roms/:id/states', query: { rom: rom.id }, what: 'dolphin' },
    async ({ query }) => {
      const [manual, auto] = await Promise.all([
        parseResponse(client.states.$get({ query: { ...query, type: 'manual' } })),
        parseResponse(client.states.$get({ query: { ...query, type: 'auto' } })),
      ])
      return [...manual, ...auto]
    },
  )

  useEffect(() => {
    focusPauseMenu('main')
  }, [])

  async function save() {
    await onSave()
    await reloadStates()
  }

  const exitActions = useExitActions({
    busy,
    exit: onExit,
    linked: false,
    saveSnapshot: onSave,
    setBusy,
  })

  return (
    <div className='game-overlay absolute inset-0'>
      <PauseMenu
        cover={cover?.src}
        exitActions={exitActions}
        onBack={back}
        onOpen={open}
        onResume={onClose}
        onSave={save}
        page={page}
        pages={{
          controls: <DolphinControls />,
          load: (
            <DolphinStates
              onLoad={async (state) => {
                await loadSnapshot(state)
                await onClose()
              }}
              states={states}
            />
          ),
          settings: (
            <div className={menuSettingsPage}>
              <MenuSettings
                details={
                  stats ? (
                    <p className='text-sm text-white/80' data-testid='dolphin-stats'>
                      {t('dolphin.stats', {
                        fps: Math.round(stats.fps),
                        speed: Math.round(stats.speed * 100),
                        vps: Math.round(stats.vps),
                      })}
                    </p>
                  ) : undefined
                }
                fullscreen={<PageFullscreen />}
              >
                <section className='game-overlay-peek-dim flex flex-col gap-2'>
                  <MenuSwitch
                    checked={!speedLimit}
                    icon='icon-[mdi--fast-forward]'
                    label={t('dolphin.unlimitedSpeed')}
                    onToggle={() => setSpeedLimit(!speedLimit)}
                    testId='dolphin-unlimited-speed'
                  />
                </section>
              </MenuSettings>
            </div>
          ),
        }}
        saveCount={states?.length}
        title={getRomGoodcodes(rom).rom}
        where='device'
      />
    </div>
  )
}
