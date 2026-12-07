import { clsx } from 'clsx'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { orderedShaders } from '#@/consoles/shaders.ts'
import { ShaderBar } from '#@/pages/library/components/shader-bar.tsx'

// The shader control on a pause menu's settings page, for a game on this device or one on the server

interface Look {
  id: string
  name: string
}

/**
 * The shader shown, where it is in the list by kind, and arrows to the one before and after. `apply` shows the one the
 * presses stop on, and throws when it can't; a button fades the menu back, so the game shows, until it's pressed again.
 * Reset goes back to the shader for all consoles. `locked`, when given, says why it can't be changed now
 */
export function ShaderPicker({
  apply,
  forAll,
  locked,
  startId,
  startInherited,
}: Readonly<{
  apply: (id: string, inherit: boolean) => Promise<void>
  forAll: string
  locked?: ReactNode
  startId: string
  startInherited: boolean
}>) {
  const { t } = useTranslation()
  // Off, then each kind's shaders together, in the order of the bar under them
  const looks: Look[] = orderedShaders.map(({ id, name }) => ({ id, name: id ? name : t('settings.shaderOff') }))
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      looks.findIndex((look) => look.id === startId),
    ),
  )
  const [inherited, setInherited] = useState(startInherited)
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

  // The look shown, at once on every press; only the one the presses stop on is applied
  const indexRef = useRef(index)
  const applyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const applying = useRef(0)
  useEffect(() => () => clearTimeout(applyTimer.current), [])

  async function applyLook(lookIndex: number, inherit: boolean) {
    applying.current += 1
    const attempt = applying.current
    setStatus('loading')
    try {
      await apply(looks[lookIndex].id, inherit)
    } catch {
      if (attempt === applying.current) {
        setStatus('failed')
      }
      return
    }
    // A later press has taken over
    if (attempt === applying.current) {
      setStatus('idle')
    }
  }

  function step(direction: -1 | 1) {
    if (locked) {
      return
    }
    indexRef.current = (indexRef.current + direction + looks.length) % looks.length
    setIndex(indexRef.current)
    setInherited(false)
    clearTimeout(applyTimer.current)
    applyTimer.current = setTimeout(() => applyLook(indexRef.current, false), 200)
  }

  // Back to the shader for all consoles
  async function reset() {
    if (locked) {
      return
    }
    clearTimeout(applyTimer.current)
    indexRef.current = Math.max(
      0,
      looks.findIndex((look) => look.id === forAll),
    )
    setIndex(indexRef.current)
    setInherited(true)
    await applyLook(indexRef.current, true)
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
          disabled={inherited || Boolean(locked)}
          onClick={reset}
          title={t('settings.shaderSameAsAll')}
          type='button'
        >
          <span className='icon-[mdi--restore] size-3.5' />
          {t('common.reset')}
        </button>
      </div>
      {locked ? <p className='text-sm text-white/70'>{locked}</p> : null}
      <div
        className={clsx(
          locked && 'opacity-50',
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
