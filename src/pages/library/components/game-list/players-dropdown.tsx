import { Button, DropdownMenu } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

// The games list's players: Any, or games for at least 2, 3 or 4, from the most players each game is known to have.
// Together counts only what play together here can do: a game for 4 on a console with 2 controllers is for 2 (see the
// server's PlayersFilter). Both are kept in the address, beside the sort and the search

interface PlayersDropdownProps {
  /** The address of the list with these players, and whether only what can be played together counts */
  buildPlayersLink: (players: string, together: boolean) => string
  players: string
  together: boolean
}

export function PlayersDropdown({ buildPlayersLink, players, together }: Readonly<PlayersDropdownProps>) {
  const { t } = useTranslation()
  const options = [
    { label: t('gameList.playersAny'), value: '' },
    { label: t('gameList.playersAtLeast', { count: 2 }), value: '2' },
    { label: t('gameList.playersAtLeast', { count: 3 }), value: '3' },
    { label: t('gameList.playersAtLeast', { count: 4 }), value: '4' },
  ]
  const current = options.find(({ value }) => value === players) ?? options[0]

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        <Button data-testid='players-filter' variant={players ? 'solid' : 'soft'}>
          <span className='icon-[mdi--account-multiple]' />
          {players ? current.label : t('gameList.players')}
          <DropdownMenu.TriggerIcon />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        <DropdownMenu.Label>{t('gameList.players')}</DropdownMenu.Label>
        {options.map(({ label, value }) => (
          <DropdownMenu.Item asChild key={value || 'any'}>
            <Link to={buildPlayersLink(value, together)}>
              <span className={clsx('icon-[mdi--check]', { 'opacity-0': value !== players })} />
              {label}
            </Link>
          </DropdownMenu.Item>
        ))}
        <DropdownMenu.Separator />
        <DropdownMenu.Item asChild>
          <Link to={buildPlayersLink(players, !together)}>
            <span className={clsx('icon-[mdi--check]', { 'opacity-0': !together })} />
            {t('gameList.playersTogether')}
          </Link>
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  )
}
