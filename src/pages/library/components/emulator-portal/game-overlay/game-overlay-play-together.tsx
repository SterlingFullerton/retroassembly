import { clsx } from 'clsx'
import { attemptAsync, delay } from 'es-toolkit'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveConsole } from '#@/consoles/registry.ts'
import { defaultPreference } from '#@/constants/preference.ts'
import { isStarted } from '#@/emulator/adapter.ts'
import { watchCoreFrameSize } from '#@/emulator/core-frame-size.ts'
import { type PictureArea, watchGamePicture } from '#@/emulator/game-picture.ts'
import { guestLookStyle, pictureSize } from '#@/emulator/guest-look.ts'
import { getLinkedPlaces, hostLinkedGuest, isLinked, subscribeLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import {
  closeSeat,
  moveHost,
  movePlayer,
  removePlayer,
  startSharing,
  stopSharing,
} from '#@/emulator/play-together-session.ts'
import { useEmulatorLaunched } from '#@/pages/library/atoms.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { getGameShader } from '#@/pages/library/components/emulator-portal/game-overlay/game-overlay-shader.tsx'
import { useGuestLook } from '#@/pages/library/components/emulator-portal/game-overlay/guest-look-picker.tsx'
import { loadShaderPreset, showHostShader } from '#@/pages/library/components/emulator-portal/host-shader-layer.ts'
import { showClearPicture, showLook } from '#@/pages/library/components/emulator-portal/live-shader.ts'
import { useSharing } from '#@/pages/library/hooks/use-play-together.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'

// Playing together, from the host's side: in the pause menu's Play together page, a button that shares the running game,
// which lists it in Join a game for guests to join, one for each of the console's other controllers

const button =
  'flex h-12 shrink-0 items-center gap-3 rounded-full border border-solid border-white bg-black/30 px-4 text-white transition-colors hover:bg-white/15'
const focusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '24px' })
// A player number to move a guest to, filled for the one they play as
const placeButton =
  'flex size-9 shrink-0 items-center justify-center rounded-full border border-solid border-white/40 text-sm text-white/90 transition-colors hover:bg-white/15 aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-black'
const placeFocusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '18px' })
// A round icon button at the end of a seat's row: change seat, or remove a guest
const iconButton =
  'flex size-9 shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 aria-expanded:bg-white aria-expanded:text-black'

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

/**
 * Whether the host's shader is off for now, as it is while anyone's joined: their picture is what guests are sent. Not
 * in a linked game, where each friend is sent their own console's
 */
export function useClearForGuests() {
  const sharing = useSharing()
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  return sharing.stage === 'sharing' && sharing.guests.length > 0 && !linked
}

/**
 * Turns the host's shader off while anyone's joined, and back on once they've all gone. A shader's fine lines, scaled
 * down to be sent, come out as stripes on a guest's screen, and each guest has their own look instead (see
 * guest-look.ts). A game restarted in place starts with its shader again, and has it turned off again
 */
export function ClearPictureForGuests() {
  const clear = useClearForGuests()
  const { emulator } = useSession()
  const rom = useRom()
  const { preference } = usePreference()
  const latest = useRef(preference)
  useEffect(() => {
    latest.current = preference
  }, [preference])
  const platform = rom?.platform
  const hostScreen =
    (preference.emulator.playTogether ?? defaultPreference.emulator.playTogether).hostScreen ?? 'shader'
  // The size of the core's frame, as RetroArch tells the plain shader (see core-frame-size.ts)
  const coreSize = useRef<{ height: number; width: number }>(undefined)
  // The host's shader couldn't be run over the picture: their look is laid over it instead
  const [shaderFailed, setShaderFailed] = useState(false)

  useEffect(() => {
    if (!clear || !emulator || !platform || !getGameShader(emulator, latest.current, platform)) {
      return
    }
    let over = false
    const canvas = emulator.getCanvas()
    // Listening before the plain shader's set up, as that's when RetroArch asks where to tell the size
    const stopWatchingSize = watchCoreFrameSize(canvas, (size) => {
      coreSize.current = size
    })
    async function turnOff() {
      // A game restarted in place takes a moment before it can change shaders
      for (let tries = 0; tries < 40; tries += 1) {
        const status = emulator?.getStatus()
        if (over || isStarted(status)) {
          break
        }
        await delay(250)
      }
      if (!over && emulator) {
        try {
          showClearPicture(emulator)
        } catch {
          // A game that's gone has nothing to show it on
        }
      }
    }
    // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
    turnOff()
    return () => {
      over = true
      stopWatchingSize()
      coreSize.current = undefined
      // oxlint-disable-next-line typescript/no-floating-promises -- a game that's gone has nothing to show it on
      attemptAsync(() => showLook(emulator, getGameShader(emulator, latest.current, platform)))
    }
  }, [clear, emulator, platform])

  // The host's own shader, run over the plain picture
  useEffect(() => {
    const shader = emulator && platform ? getGameShader(emulator, latest.current, platform) : ''
    if (!clear || !emulator || !platform || hostScreen !== 'shader' || !shader) {
      return
    }
    let over = false
    let stop: (() => void) | undefined
    setShaderFailed(false)
    async function start() {
      try {
        const preset = await loadShaderPreset(shader)
        if (over || !emulator || !platform) {
          return
        }
        stop = showHostShader(emulator.getCanvas(), preset, () => coreSize.current ?? pictureSize(platform))
      } catch (error) {
        console.warn('The shader could not be run over the shared picture', error)
        if (!over) {
          setShaderFailed(true)
        }
      }
    }
    // oxlint-disable-next-line typescript/no-floating-promises -- it answers for its own failures
    start()
    return () => {
      over = true
      stop?.()
    }
  }, [clear, emulator, hostScreen, platform])

  // In place of the shader, the host's own look, as each guest has theirs, laid over the picture on the canvas
  const look = useGuestLook()
  const showLookLayer = hostScreen === 'look' || shaderFailed
  useEffect(() => {
    const style = guestLookStyle(look, platform)
    if (!clear || !emulator || !style || !showLookLayer) {
      return
    }
    const canvas = emulator.getCanvas()
    const layer = document.createElement('div')
    layer.dataset.testid = 'host-look'
    Object.assign(layer.style, style, {
      display: 'none',
      pointerEvents: 'none',
      position: 'fixed',
      zIndex: getComputedStyle(canvas).zIndex,
    })
    // Just after the canvas, so it's over the game and under the menu
    canvas.after(layer)
    let area: PictureArea | undefined
    function place() {
      // A turned picture (see rotate-game.ts) has no look over it
      if (!area || canvas.dataset.turned) {
        layer.style.display = 'none'
        return
      }
      const box = canvas.getBoundingClientRect()
      Object.assign(layer.style, {
        display: '',
        height: `${area.height * box.height}px`,
        left: `${box.left + area.left * box.width}px`,
        top: `${box.top + area.top * box.height}px`,
        width: `${area.width * box.width}px`,
      })
    }
    const stopWatching = watchGamePicture(canvas, (found) => {
      area = found
      place()
    })
    globalThis.addEventListener('resize', place)
    return () => {
      stopWatching()
      globalThis.removeEventListener('resize', place)
      layer.remove()
    }
  }, [clear, emulator, look, platform, showLookLayer])
  return null
}

export function GameOverlayPlayTogether() {
  const { t } = useTranslation()
  const sharing = useSharing()
  // The seat whose Move is open, showing the seats it can go to
  const [movingSeat, setMovingSeat] = useState<number>()
  // Whether Stop sharing is asking first, as it does while someone's joined
  const [confirmingStop, setConfirmingStop] = useState(false)
  const keepSharing = useRef<HTMLButtonElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)
  // Whether it asked, so declining puts the focus back on Stop sharing rather than nowhere
  const asked = useRef(false)
  const anyoneJoined = sharing.stage === 'sharing' && sharing.guests.length > 0
  useEffect(() => {
    if (confirmingStop) {
      asked.current = true
      keepSharing.current?.focus({ preventScroll: true })
    } else if (asked.current) {
      asked.current = false
      stopButton.current?.focus({ preventScroll: true })
    }
  }, [confirmingStop])
  // Nothing left to ask once everyone's gone
  if (confirmingStop && !anyoneJoined) {
    setConfirmingStop(false)
  }
  const { core, emulator } = useSession()
  const rom = useRom()
  // A linked DS game gives each friend a console of their own, which they stay on (see emulator/linked-ds/)
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  if (!emulator || !rom) {
    return null
  }

  const { controls, players } = resolveConsole(rom.platform, core)
  const places = linked ? getLinkedPlaces() : players - 1

  async function share() {
    if (emulator && rom) {
      await startSharing({
        controls,
        core,
        emulator,
        places,
        platform: rom.platform,
        title: getRomGoodcodes(rom).rom,
        ...(linked ? { hostGuest: hostLinkedGuest, rom: rom.id, seatHost: () => false } : {}),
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
  const closedSeats = new Set(sharing.stage === 'sharing' ? sharing.closed : [])
  const seated = new Set([...guests.map(({ player }) => player), sharing.stage === 'sharing' ? sharing.host : 1])
  const nextOpenSeat = Array.from({ length: places + 1 }, (_, index) => index + 1).find(
    (seat) => !seated.has(seat) && !closedSeats.has(seat),
  )
  return (
    <section className='game-overlay-peek-dim flex flex-col gap-2' data-testid='play-together'>
      {/* Every seat, in order: the host's, each guest's and the open ones. Move offers the other seats, and taking one
          that's taken swaps the two; a guest can also be removed */}
      {sharing.stage === 'sharing' ? (
        <ol className='m-0 flex list-none flex-col p-0' data-testid='play-together-seats'>
          {Array.from({ length: places + 1 }, (_, index) => index + 1).map((seat) => {
            const isHost = seat === sharing.host
            const guest = guests.find(({ player }) => player === seat)
            const taken = isHost || Boolean(guest)
            // The next seat to fill says someone can take it now, from Join a game; the others are just open
            const isClosed = closedSeats.has(seat)
            let name = listed && seat === nextOpenSeat ? t('playTogether.waiting') : t('playTogether.open')
            if (isClosed) {
              name = t('playTogether.closed')
            }
            if (isHost) {
              name = t('playTogether.you')
            } else if (guest) {
              name = guest.guest ?? t('playTogether.guest')
            }
            const moving = movingSeat === seat
            return (
              <li className='flex flex-col gap-2 border-b border-white/10 py-2' key={seat}>
                <div className='flex items-center gap-3'>
                  <span
                    className={clsx(
                      'flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                      isHost ? 'bg-(--accent-9) text-white' : 'bg-white/15 text-white',
                    )}
                  >
                    {seat}
                  </span>
                  <span className={clsx('min-w-0 flex-1 text-sm break-words', taken ? 'text-white' : 'text-white/50')}>
                    {name}
                  </span>
                  {/* The same two places on every row, so the buttons line up whether or not a seat has them */}
                  {taken && linked ? <span aria-hidden className='size-9 shrink-0' /> : null}
                  {taken && !linked ? (
                    <button
                      aria-expanded={moving}
                      aria-label={t('playTogether.changeSeat', { name })}
                      className={iconButton}
                      data-sn-enabled
                      data-sn-focus-style={placeFocusStyle}
                      onClick={() => setMovingSeat(moving ? undefined : seat)}
                      title={t('playTogether.changeSeat', { name })}
                      type='button'
                    >
                      <span className='icon-[mdi--swap-vertical] size-5' />
                    </button>
                  ) : null}
                  {taken ? null : (
                    // An empty seat can be closed, so no one joining is given it, and opened again
                    <button
                      aria-label={
                        isClosed ? t('playTogether.openSeat', { seat }) : t('playTogether.closeSeat', { seat })
                      }
                      aria-pressed={isClosed}
                      className={iconButton}
                      data-sn-enabled
                      data-sn-focus-style={placeFocusStyle}
                      onClick={() => closeSeat(seat, !isClosed)}
                      title={isClosed ? t('playTogether.openSeat', { seat }) : t('playTogether.closeSeat', { seat })}
                      type='button'
                    >
                      <span
                        className={clsx(
                          'size-5',
                          isClosed ? 'icon-[mdi--lock]' : 'icon-[mdi--lock-open-variant-outline]',
                        )}
                      />
                    </button>
                  )}
                  {guest ? (
                    <button
                      aria-label={t('playTogether.removePlayer', { name })}
                      className={iconButton}
                      data-sn-enabled
                      data-sn-focus-style={placeFocusStyle}
                      onClick={() => removePlayer(seat)}
                      title={t('playTogether.removePlayer', { name })}
                      type='button'
                    >
                      <span className='icon-[mdi--account-remove] size-5' />
                    </button>
                  ) : (
                    <span aria-hidden className='size-9 shrink-0' />
                  )}
                </div>
                {moving ? (
                  <div className='flex flex-wrap items-center gap-2 pl-11'>
                    <span className='text-xs text-white/60'>{t('playTogether.seat')}</span>
                    {Array.from({ length: places + 1 }, (_, index) => index + 1)
                      .filter((each) => each !== seat && !closedSeats.has(each))
                      .map((each) => (
                        <button
                          aria-label={t('playTogether.asPlayer', { player: each })}
                          className={placeButton}
                          data-sn-enabled
                          data-sn-focus-style={placeFocusStyle}
                          key={each}
                          onClick={() => {
                            setMovingSeat(undefined)
                            if (isHost) {
                              moveHost(each)
                            } else {
                              movePlayer(seat, each)
                            }
                          }}
                          type='button'
                        >
                          {each}
                        </button>
                      ))}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
      {sharing.stage === 'starting' ? <div className='text-sm text-white/70'>{t('playTogether.starting')}</div> : null}
      {sharing.stage === 'failed' ? <div className='text-sm text-[#ffc46b]'>{t('playTogether.failed')}</div> : null}
      {confirmingStop ? (
        <div className='flex flex-col gap-3'>
          <p className='text-sm text-[#ffc46b]'>{t('pauseMenu.exitEndsSharing')}</p>
          <div className='flex flex-wrap gap-3'>
            <button
              className={button}
              data-sn-enabled
              data-sn-focus-style={focusStyle}
              onClick={() => {
                setConfirmingStop(false)
                stopSharing()
              }}
              type='button'
            >
              <span className='icon-[mdi--close] size-5' />
              <span className='text-[15px]'>{t('playTogether.stop')}</span>
            </button>
            <button
              className={button}
              data-sn-enabled
              data-sn-focus-style={focusStyle}
              onClick={() => setConfirmingStop(false)}
              ref={keepSharing}
              type='button'
            >
              <span className='text-[15px]'>{t('playTogether.keepSharing')}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className='flex'>
          <button
            className={button}
            data-sn-enabled
            data-sn-focus-style={focusStyle}
            onClick={() => {
              if (idle) {
                // oxlint-disable-next-line typescript/no-floating-promises -- it shows its own failures
                share()
              } else if (anyoneJoined) {
                setConfirmingStop(true)
              } else {
                stopSharing()
              }
            }}
            ref={stopButton}
            type='button'
          >
            <span className={idle ? 'icon-[mdi--account-multiple-plus] size-5' : 'icon-[mdi--close] size-5'} />
            <span className='text-[15px]'>{buttonLabel}</span>
          </button>
        </div>
      )}
    </section>
  )
}
