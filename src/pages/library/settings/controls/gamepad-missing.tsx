import { Button } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { chooseController } from '#@/utils/client/gamepad.ts'
import { GamepadTitle } from './gamepad-title.tsx'

/**
 * The controller chosen as player 1 while it's unplugged: still the choice, so it's player 1 again once it's back, or
 * forgotten here
 */
export function GamepadMissing({ id, standIn }: Readonly<{ id: string; standIn: boolean }>) {
  const { t } = useTranslation()
  return (
    <section className='rounded-md border border-dashed border-(--gray-7) p-4' data-sn-section=''>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-2'>
        <h3 className='flex min-w-0 flex-wrap items-baseline gap-x-2 font-semibold text-(--gray-11)'>
          <span className='icon-[mdi--gamepad-variant-outline] shrink-0 self-center' />
          <GamepadTitle id={id} />
        </h3>
        <Button color='gray' onClick={() => chooseController(undefined)} size='1' type='button' variant='soft'>
          {t('gamepad.forget')}
        </Button>
      </div>
      <p className='mt-2 text-sm text-(--amber-11)'>{t(standIn ? 'gamepad.chosenMissing' : 'gamepad.notConnected')}</p>
    </section>
  )
}
