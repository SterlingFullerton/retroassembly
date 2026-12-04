import { useTranslation } from 'react-i18next'
import { defaultPreference } from '#@/constants/preference.ts'
import { type GuestLook, guestLooks } from '#@/emulator/guest-look.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'

const lookButton =
  'flex h-10 items-center rounded-full border border-solid border-white/40 px-4 text-sm text-white/90 transition-colors hover:bg-white/15 aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-black'
const focusStyle = JSON.stringify({ backgroundColor: 'rgba(255, 255, 255, 0.3)', borderRadius: '20px' })

/** The look a guest has picked for games they join */
export function useGuestLook(): GuestLook {
  const { preference } = usePreference()
  return (preference.emulator.playTogether ?? defaultPreference.emulator.playTogether).guestLook ?? 'off'
}

/** The look of games joined, in a guest's game menu: one button for each, the one picked filled */
export function GuestLookPicker() {
  const { t } = useTranslation()
  const { update } = usePreference()
  const look = useGuestLook()
  return (
    <section className='flex flex-col gap-2'>
      <h3 className='text-sm font-semibold tracking-wide text-white/70 uppercase'>{t('playTogether.look')}</h3>
      <div className='flex flex-wrap gap-2'>
        {guestLooks.map((each) => (
          <button
            aria-pressed={each === look}
            className={lookButton}
            data-sn-enabled
            data-sn-focus-style={focusStyle}
            data-testid={`guest-look-${each}`}
            key={each}
            onClick={() => update({ emulator: { playTogether: { guestLook: each } } })}
            type='button'
          >
            {t(`playTogether.looks.${each}`)}
          </button>
        ))}
      </div>
    </section>
  )
}
