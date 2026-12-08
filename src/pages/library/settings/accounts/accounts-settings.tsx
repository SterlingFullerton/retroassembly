import { Badge, Callout, TextField } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useAtom } from 'jotai'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR, { useSWRConfig } from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import type { Account } from '#@/api/types.ts'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { usePermissions } from '#@/pages/library/hooks/use-permissions.ts'
import { useAgo } from '#@/pages/library/platform/rom/components/use-ago.ts'
import { chosenAccountAtom, phoneShowsAccountAtom } from './add-account.tsx'
import { DeleteUserDialog } from './delete-user-dialog.tsx'
import { UserTabContent } from './user-tab-content.tsx'

const roleNames = { admin: 'auth.admin', contributor: 'auth.contributor', player: 'auth.player' }

/** Past this many accounts the list gets a box to find one by name */
const filterFrom = 10

/** The signed-in account first, then the most recently active, then those never signed in, by name */
function sortAccounts(accounts: Account[], currentUserId: string) {
  return accounts.toSorted((a, b) => {
    if (a.id === currentUserId || b.id === currentUserId) {
      return a.id === currentUserId ? -1 : 1
    }
    const activeA = a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0
    const activeB = b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0
    return activeB - activeA || a.username.localeCompare(b.username)
  })
}

/** One account's row in the table: its initial and name with a badge if it's yours, its role, and when it was last used */
function AccountRow({
  account,
  ago,
  current,
  onSelect,
  selected,
}: Readonly<{
  account: Account
  ago: (date: Date | string) => string
  current: boolean
  onSelect: () => void
  selected: boolean
}>) {
  const { t } = useTranslation()
  return (
    <button
      aria-current={selected ? 'true' : undefined}
      className={clsx(
        'col-span-3 grid grid-cols-subgrid items-center rounded-md px-2 py-2 text-left text-sm',
        selected ? 'bg-(--accent-a3)' : 'hover:bg-(--gray-a3)',
      )}
      data-sn-enabled=''
      onClick={onSelect}
      type='button'
    >
      <span className='flex min-w-0 items-center gap-2'>
        <span className='grid size-6 shrink-0 place-items-center rounded-full bg-(--accent-9) text-xs font-semibold text-white uppercase'>
          {account.username.trim().charAt(0) || <span className='icon-[mdi--account]' />}
        </span>
        <span className='truncate font-medium'>{account.username}</span>
        {current ? (
          <Badge className='shrink-0' color='grass' size='1'>
            {t('common.you')}
          </Badge>
        ) : null}
      </span>
      <span>
        {account.isSuper ? (
          <Badge color='amber' size='1'>
            {t('auth.owner')}
          </Badge>
        ) : (
          t(roleNames[account.role] ?? roleNames.player)
        )}
      </span>
      <span className='truncate text-(--gray-11)'>
        {account.lastActivityAt ? ago(account.lastActivityAt) : t('common.never')}
      </span>
    </button>
  )
}

/** Every account on the server, for an admin: their names, roles and passwords, adding one and deleting one */
export function AccountsSettings() {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const { currentUser } = useGlobalLoaderData()
  // Shared with the Add account button beside the page's title, which chooses the account it adds
  const [chosenId, setSelectedUserId] = useAtom(chosenAccountAtom)
  const selectedUserId = chosenId ?? currentUser.id
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  // On a phone, the list or one account at a time; on a computer, both side by side
  const [phoneShowsAccount, setPhoneShowsAccount] = useAtom(phoneShowsAccountAtom)
  // Opened again, the page starts from the signed-in account and, on a phone, the table
  useEffect(
    () => () => {
      setSelectedUserId(null)
      setPhoneShowsAccount(false)
    },
    [setSelectedUserId, setPhoneShowsAccount],
  )
  const [filter, setFilter] = useState('')
  const ago = useAgo()

  // Only the admin may list every account, so no one else asks
  const { isAdmin } = usePermissions()
  const { data: users, error: usersError } = useSWR(isAdmin ? { endpoint: 'users', method: 'get' } : null, () =>
    parseResponse(client.users.$get()),
  )

  // Everyone else has only their own account, under Account
  if (!isAdmin) {
    return null
  }

  // The chosen account, or the first one while the list is loading or the chosen one was just deleted
  const selected = users?.find((account) => account.id === selectedUserId) ?? users?.[0]
  const showFilter = (users?.length ?? 0) > filterFrom
  const query = showFilter ? filter.trim().toLowerCase() : ''
  const shown = users
    ? sortAccounts(users, currentUser.id).filter(({ username }) => username.toLowerCase().includes(query))
    : []

  return (
    <div>
      {usersError ? (
        <Callout.Root className='mb-4' color='red'>
          <Callout.Icon>
            <span className='icon-[mdi--information]' />
          </Callout.Icon>
          <Callout.Text>{usersError.message || t('error.unknown')}</Callout.Text>
        </Callout.Root>
      ) : null}

      {/* The server's accounts, and everything about the chosen one beside them */}
      <div className='flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8'>
        <nav
          aria-label={t('common.accounts')}
          // On a computer it stays in view and scrolls on its own, so the chosen account's details never scroll away
          className={clsx(
            'flex w-full shrink-0 flex-col lg:sticky lg:top-4 lg:max-h-[calc(100dvh-12rem)] lg:w-96',
            phoneShowsAccount && 'max-lg:hidden',
          )}
          data-sn-section=''
        >
          {showFilter ? (
            <TextField.Root
              aria-label={t('common.search')}
              className='mb-3 shrink-0'
              onChange={(event) => setFilter(event.target.value)}
              placeholder={t('common.search')}
              type='search'
              value={filter}
            >
              <TextField.Slot>
                <span className='icon-[mdi--magnify]' />
              </TextField.Slot>
            </TextField.Root>
          ) : null}
          {/* A small table: its headings, then the rows, which scroll on their own under them; each row a button, its
              three parts lined up in the headings' columns */}
          <div className='-mx-1 grid min-h-0 grid-cols-[minmax(0,1fr)_auto_6.5rem] grid-rows-[auto_minmax(0,1fr)] gap-x-4 px-1'>
            <div className='col-span-3 grid grid-cols-subgrid border-b border-(--gray-a5) px-2 pb-2 text-xs font-medium text-(--gray-11)'>
              <span>{t('auth.username')}</span>
              <span>{t('auth.role')}</span>
              <span>{t('auth.lastActive')}</span>
            </div>
            <div className='col-span-3 -mx-1 grid min-h-0 grid-cols-subgrid content-start gap-y-0.5 overflow-y-auto px-1 pt-1'>
              {query && shown.length === 0 ? (
                <div className='col-span-3 px-2 py-2 text-sm text-(--gray-11)'>
                  {t('accounts.noMatches', { query: filter.trim() })}
                </div>
              ) : null}
              {shown.map((account) => (
                <AccountRow
                  account={account}
                  ago={ago}
                  current={account.id === currentUser.id}
                  key={account.id}
                  onSelect={() => {
                    setSelectedUserId(account.id)
                    setPhoneShowsAccount(true)
                  }}
                  selected={account.id === selected?.id}
                />
              ))}
            </div>
          </div>
        </nav>

        <div
          className={clsx(
            'min-w-0 flex-1 lg:border-l lg:border-(--gray-a4) lg:pl-8',
            phoneShowsAccount || 'max-lg:hidden',
          )}
          data-sn-section=''
        >
          <button
            className='mb-4 flex items-center gap-1 text-sm text-(--accent-11) lg:hidden'
            data-sn-enabled=''
            onClick={() => setPhoneShowsAccount(false)}
            type='button'
          >
            <span className='icon-[mdi--chevron-left] size-5' />
            {t('accounts.allAccounts')}
          </button>
          {selected ? (
            <UserTabContent
              account={selected}
              canDelete={!selected.isSuper}
              key={selected.id}
              onDelete={() => setDeleteDialogOpen(true)}
              ownSettings={false}
              user={selected}
            />
          ) : null}
        </div>
      </div>

      <DeleteUserDialog
        onOpenChange={setDeleteDialogOpen}
        onSuccess={async () => {
          await mutate({ endpoint: 'users', method: 'get' })
          // Switch to the signed-in account after deletion
          setSelectedUserId(currentUser.id)
          setPhoneShowsAccount(false)
        }}
        open={deleteDialogOpen}
        userId={selected?.id ?? selectedUserId}
      />
    </div>
  )
}
