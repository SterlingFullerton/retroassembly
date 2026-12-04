import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveConsole } from '#@/consoles/registry.ts'
import { startSharing, stopSharing } from '#@/emulator/play-together-session.ts'
import { useEmulatorLaunched } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useSharing } from '#@/pages/library/hooks/use-play-together.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'

// Playing together, from the host's side: in the pause menu's Play together page, a button that shares the running game,
// which lists it in Join a game for guests to join, one for each of the console's other controllers

const button =
  'flex h-12 shrink-0 items-center gap-3 rounded-full border border-solid border-white bg-black/30 px-4 text-white transition-colors hover:bg-white/15'
const focusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '24px' })

/** Ends the sharing when the game does. It's part of the game's screen, so it's there for as long as the game is */
export function PlayTogetherLifetime() {
  const [launched] = useEmulatorLaunched()
  useEffect(() => {
    if (launched) {
      return stopSharing
    }
  }, [launched])
  return null
}

export function GameOverlayPlayTogether() {
  const { t } = useTranslation()
  const sharing = useSharing()
  const { core, emulator } = useSession()
  const rom = useRom()
  if (!emulator || !rom) {
    return null
  }

  const { controls, players } = resolveConsole(rom.platform, core)
  const places = players - 1

  async function share() {
    if (emulator && rom) {
      await startSharing({
        controls,
        core,
        emulator,
        places,
        platform: rom.platform,
        title: getRomGoodcodes(rom).rom,
      })
    }
  }

  const idle = sharing.stage === 'idle' || sharing.stage === 'failed'
  const guests = sharing.stage === 'sharing' ? sharing.guests : []
  const listed = sharing.stage === 'sharing' && sharing.listed
  let buttonLabel = t('playTogether.stop')
  if (idle) {
    buttonLabel = places > 1 ? t('playTogether.invitePlayers') : t('playTogether.invite')
  }
  return (
    <section className='game-overlay-peek-dim flex flex-col gap-2' data-testid='play-together'>
      {guests.map(({ guest, player }) => (
        <div className='text-sm' key={player}>
          {guest ? t('playTogether.connectedNamed', { guest, player }) : t('playTogether.connected', { player })}
        </div>
      ))}
      {listed ? (
        <div className='text-sm text-white/70' data-testid='play-together-waiting'>
          {guests.length > 0
            ? t('playTogether.waitingAnother', { joinGame: t('nav.joinGame') })
            : t('playTogether.waitingListed', { joinGame: t('nav.joinGame') })}
        </div>
      ) : null}
      {sharing.stage === 'sharing' && !listed && places > 1 && guests.length > 0 ? (
        <div className='text-sm text-white/70'>{t('playTogether.full')}</div>
      ) : null}
      {sharing.stage === 'starting' ? <div className='text-sm text-white/70'>{t('playTogether.starting')}</div> : null}
      {sharing.stage === 'failed' ? <div className='text-sm text-[#ffc46b]'>{t('playTogether.failed')}</div> : null}
      <div className='flex'>
        <button
          className={button}
          data-sn-enabled
          data-sn-focus-style={focusStyle}
          onClick={idle ? share : stopSharing}
          type='button'
        >
          <span className={idle ? 'icon-[mdi--account-multiple-plus] size-5' : 'icon-[mdi--close] size-5'} />
          <span className='text-[15px]'>{buttonLabel}</span>
        </button>
      </div>
    </section>
  )
}
