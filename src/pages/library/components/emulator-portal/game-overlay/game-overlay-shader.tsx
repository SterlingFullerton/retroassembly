import { clsx } from 'clsx'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { orderedShaders } from '#@/consoles/shaders.ts'
import type { PlatformName } from '#@/constants/platform.ts'
import { defaultPreference, type Preference } from '#@/constants/preference.ts'
import { isStarted } from '#@/emulator/adapter.ts'
import { isLinked, subscribeLinked } from '#@/emulator/linked-ds/linked-consoles.ts'
import { deferShader } from '#@/pages/library/components/emulator-portal/deferred-shaders.ts'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { getLaunchedShader, showLook } from '#@/pages/library/components/emulator-portal/live-shader.ts'
import { ShaderBar } from '#@/pages/library/components/shader-bar.tsx'
import { saveDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { useSharing } from '#@/pages/library/hooks/use-play-together.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'

// Switching shaders live in the pause menu

interface Look {
  id: string
  name: string
}

// The look each running emulator shows, once changed here: the menu is made afresh each time it opens, and the settings
// in the page still say the one the game started with
const shownLooks = new WeakMap<object, { id: string; inherited: boolean }>()

/** The shader last picked in the pause menu for the game `emulator` runs, if one was: its id, or '' for off */
export function getShownShader(emulator: object) {
  return shownLooks.get(emulator)?.id
}

/**
 * The shader the game `emulator` runs shows: the one last picked in the pause menu, else the console's own in `preference`,
 * else the one for all consoles. '' for none
 */
export function getGameShader(emulator: object, preference: Preference, platform: string) {
  const picked = getShownShader(emulator)
  if (picked !== undefined) {
    return picked
  }
  const launched = getLaunchedShader(emulator)
  if (launched !== undefined) {
    return launched
  }
  const own = preference.emulator.platform[platform as PlatformName]?.shader
  return own === 'inherit' || own === undefined ? preference.emulator.shader || '' : own || ''
}

/**
 * The shader, on the pause menu's settings page: the one shown, and where it is in the list by kind,
 * and arrows to the one before and after. It changes on the paused game at once; a button fades the menu back, so the
 * game shows, until it's pressed again. The one picked is kept for the console; Reset has the console use the shader for all consoles again
 */
export function GameOverlayShader() {
  const { t } = useTranslation()
  const { emulator } = useSession()
  const rom = useRom()
  const { preference } = usePreference()
  // Off while anyone's joined (see ClearPictureForGuests), and kept as it is until they've gone
  const sharing = useSharing()
  const linked = useSyncExternalStore(subscribeLinked, isLinked, () => false)
  const clearForGuests = sharing.stage === 'sharing' && sharing.guests.length > 0 && !linked
  const hostScreen =
    (preference.emulator.playTogether ?? defaultPreference.emulator.playTogether).hostScreen ?? 'shader'
  const platform = rom?.platform
  const own = preference.emulator.platform[platform]?.shader
  const forAll = preference.emulator.shader || ''
  // Off, then each kind's shaders together, in the order of the bar under them
  const looks: Look[] = orderedShaders.map(({ id, name }) => ({ id, name: id ? name : t('settings.shaderOff') }))
  // What was changed here last, else the settings the game started with
  const changed = emulator ? shownLooks.get(emulator) : undefined
  const startsInherited = changed ? changed.inherited : own === 'inherit' || own === undefined
  let startId = startsInherited ? forAll : own || ''
  if (changed) {
    startId = changed.id
  }
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      looks.findIndex((look) => look.id === startId),
    ),
  )
  const [inherited, setInherited] = useState(startsInherited)
  const [status, setStatus] = useState<'failed' | 'idle' | 'loading'>('idle')
  const control = useRef<HTMLButtonElement>(null)
  // The menu faded back so the game can be seen, shaders and all, for as long as the player has it so: all but the
  // shader's own controls and the button that brings the menu back (see globals.css)
  const [gameShown, setGameShown] = useState(false)
  useEffect(() => {
    const overlay = document.querySelector<HTMLElement>('.game-overlay')
    if (!overlay || !gameShown) {
      return
    }
    overlay.dataset.peek = ''
    return () => {
      delete overlay.dataset.peek
    }
  }, [gameShown])

  // The look shown, at once on every press; RetroArch is given only the one the presses stop on
  const indexRef = useRef(index)
  const applyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const applying = useRef(0)
  useEffect(() => () => clearTimeout(applyTimer.current), [])

  async function apply(lookIndex: number, inherit: boolean) {
    // Only a game that's started can change its shader; anything else is said, not passed over
    const gameStatus = emulator?.getStatus()
    if (!emulator || !isStarted(gameStatus)) {
      setStatus('failed')
      return
    }
    applying.current += 1
    const attempt = applying.current
    setStatus('loading')
    try {
      await showLook(emulator, looks[lookIndex].id)
    } catch {
      setStatus('failed')
      return
    }
    // A later press has taken over
    if (attempt !== applying.current) {
      return
    }
    shownLooks.set(emulator, { id: looks[lookIndex].id, inherited: inherit })
    setStatus('idle')
    const saved = inherit ? 'inherit' : looks[lookIndex].id
    // Kept on this device at once, but quietly: the settings in the page are what the running game was started with,
    // and changing them would have the page prepare a fresh emulator in its place, leaving the menu's buttons on one
    // that isn't running. Leaving the game puts it in them (see deferred-shaders.ts)
    saveDeviceSettings({ emulator: { platform: { [platform]: { shader: saved } } } }, { quiet: true })
    deferShader(platform, saved)
  }

  function step(direction: -1 | 1) {
    if (clearForGuests) {
      return
    }
    indexRef.current = (indexRef.current + direction + looks.length) % looks.length
    setIndex(indexRef.current)
    setInherited(false)
    clearTimeout(applyTimer.current)
    applyTimer.current = setTimeout(() => apply(indexRef.current, false), 200)
  }

  // Back to the shader for all consoles
  async function reset() {
    if (clearForGuests) {
      return
    }
    clearTimeout(applyTimer.current)
    indexRef.current = Math.max(
      0,
      looks.findIndex((look) => look.id === forAll),
    )
    setIndex(indexRef.current)
    setInherited(true)
    await apply(indexRef.current, true)
  }

  // Left and right from a gamepad or the keyboard, on the focused control, as the volume's slider takes them
  useEffect(() => {
    const element = control.current
    if (!element) {
      return
    }
    function handleAdjust(event: Event) {
      step(event instanceof CustomEvent && event.detail === 'left' ? -1 : 1)
    }
    element.addEventListener('sn:adjust', handleAdjust)
    return () => element.removeEventListener('sn:adjust', handleAdjust)
  })

  const look = looks[index]
  const arrow = 'flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-white/15'

  return (
    <section className='flex flex-col gap-2'>
      {/* Reset sits by the heading, so the section takes no more height than the volume's and a short screen fits it */}
      <div className='game-overlay-shader-head flex items-center gap-2'>
        <h3 className='mr-auto text-sm font-semibold tracking-wide text-white/70 uppercase'>{t('settings.shader')}</h3>
        <button
          aria-pressed={gameShown}
          className={clsx(
            'game-overlay-shader-clear flex h-8 items-center gap-1.5 rounded-full border border-solid border-white px-3 text-xs transition-colors',
            gameShown ? 'bg-white text-black' : 'bg-black/30 text-white hover:bg-white/15',
          )}
          data-sn-enabled
          data-sn-focus-style={JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '16px' })}
          onClick={() => setGameShown((shown) => !shown)}
          type='button'
        >
          <span className={clsx('size-3.5', gameShown ? 'icon-[mdi--eye-off]' : 'icon-[mdi--eye]')} />
          {gameShown ? t('settings.shaderShowMenu') : t('settings.shaderShowGame')}
        </button>
        <button
          className='game-overlay-shader-reset flex h-8 items-center gap-1.5 rounded-full border border-solid border-white bg-black/30 px-3 text-xs text-white transition-colors hover:bg-white/15 disabled:pointer-events-none disabled:opacity-40'
          data-sn-enabled
          data-sn-focus-style={JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '16px' })}
          disabled={inherited || clearForGuests}
          onClick={reset}
          title={t('settings.shaderSameAsAll')}
          type='button'
        >
          <span className='icon-[mdi--restore] size-3.5' />
          {t('common.reset')}
        </button>
      </div>
      {clearForGuests ? (
        <p className='text-sm text-white/70'>
          {hostScreen === 'shader' ? t('playTogether.shaderLockedWhileJoined') : t('playTogether.shaderOffWhileJoined')}
        </p>
      ) : null}
      <div
        className={clsx(
          clearForGuests && 'opacity-50',
          'game-overlay-shader flex w-full flex-col rounded-3xl border border-solid border-white bg-black/30 p-1.5 text-white',
          'transition-colors duration-300 has-[button[data-sn-adjust]:focus]:bg-white/20',
        )}
      >
        <div className='flex items-center gap-1'>
          <button
            aria-label={t('settings.shaderPrevious')}
            className={arrow}
            onClick={() => step(-1)}
            tabIndex={-1}
            type='button'
          >
            <span className='icon-[mdi--chevron-left] size-7' />
          </button>
          <button
            aria-label={`${t('settings.shader')}: ${look.name}`}
            className='flex min-w-0 flex-1 items-center gap-3 text-left outline-none'
            data-sn-adjust
            data-sn-enabled
            data-sn-focus-parent
            data-sn-focus-style={JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.2)', borderRadius: '24px' })}
            // Reset is above, off to the side: up reaches it while it can be used, else the volume
            data-sn-up={inherited ? undefined : '.game-overlay-shader-reset'}
            onClick={() => step(1)}
            ref={control}
            type='button'
          >
            <span className='flex min-w-0 flex-col'>
              <span className='flex min-w-0 items-center gap-2'>
                <span className='truncate text-lg font-semibold'>{look.name}</span>
                {status === 'idle' ? null : (
                  <span
                    className={clsx(
                      'size-5 shrink-0',
                      status === 'loading'
                        ? 'icon-[mdi--loading] animate-spin'
                        : 'icon-[mdi--alert-circle] text-red-300',
                    )}
                  />
                )}
              </span>
              <span className='flex min-w-0 gap-2 text-sm text-white/75'>
                <span>{index + 1}</span>
                {inherited ? <span className='truncate'>{t('settings.shaderSameAsAll')}</span> : null}
              </span>
            </span>
          </button>
          <button
            aria-label={t('settings.shaderNext')}
            className={arrow}
            onClick={() => step(1)}
            tabIndex={-1}
            type='button'
          >
            <span className='icon-[mdi--chevron-right] size-7' />
          </button>
        </div>
        <div className='px-3 pt-1 pb-2'>
          <ShaderBar index={index} tone='overlay' />
        </div>
      </div>
    </section>
  )
}
