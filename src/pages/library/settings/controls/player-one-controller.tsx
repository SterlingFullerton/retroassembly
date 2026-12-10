import { RadioGroup } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { useGamepads } from '#@/pages/library/hooks/use-gamepads.ts'
import { chooseOnlyWhenPressed } from '#@/pages/library/utils/spatial-navigation.ts'
import { chooseController } from '#@/utils/client/gamepad.ts'
import { SettingsTitle } from '../settings-title.tsx'
import { GamepadLiveButtons } from './gamepad-live-buttons.tsx'
import { GamepadTitle } from './gamepad-title.tsx'

/**
 * Which connected controller plays as player 1 and works the menus, when there's more than one: each with its buttons
 * lit as they're pressed, to tell them apart. Kept on this device (see chooseController)
 */
export function PlayerOneController() {
  const { t } = useTranslation()
  const { gamepad, gamepads } = useGamepads()
  const connected = (gamepads ?? []).filter((pad): pad is Gamepad => Boolean(pad?.connected))

  return (
    <div>
      <SettingsTitle>{t('gamepad.playerOne')}</SettingsTitle>
      <p className='px-4 pb-2 text-sm opacity-80'>{t('gamepad.playerOneHint')}</p>
      <RadioGroup.Root
        className='flex flex-col gap-2'
        onValueChange={(value) => chooseController(connected.find((pad) => `${pad.index}` === value))}
        value={gamepad ? `${gamepad.index}` : undefined}
      >
        {connected.map((pad) => (
          <label
            className={clsx(
              'flex cursor-pointer flex-col rounded-md border py-3',
              pad.index === gamepad?.index ? 'border-(--accent-8)' : 'border-(--gray-6)',
            )}
            key={pad.index}
          >
            <span className='flex items-baseline gap-2 px-4 font-medium'>
              <RadioGroup.Item className='self-center' onFocus={chooseOnlyWhenPressed} value={`${pad.index}`} />
              <GamepadTitle id={pad.id} />
            </span>
            <GamepadLiveButtons caption={false} id={pad.id} index={pad.index} />
          </label>
        ))}
      </RadioGroup.Root>
    </div>
  )
}
