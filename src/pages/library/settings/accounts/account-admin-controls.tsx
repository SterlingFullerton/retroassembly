import { Button, Text, TextField } from '@radix-ui/themes'
import { type SubmitEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useRevalidator } from 'react-router'
import { useSWRConfig } from 'swr'
import { client } from '#@/api/client.ts'
import type { Account } from '#@/api/types.ts'
import { usernameRule } from '#@/constants/auth.ts'
import { UserAvatar } from '#@/pages/library/components/user-avatar.tsx'
import { RolePicker } from './role-picker.tsx'

function messageOf(error: unknown, fallback: string) {
  return (error as { message?: string })?.message || fallback
}

/**
 * What an admin changes about an account: its name and its role. The library's owner stays an admin, so only their
 * name is offered; nor is an admin's own role, which one click would take away with no way for them to put it back
 */
export function AccountAdminControls({ own = false, user }: Readonly<{ own?: boolean; user: Account }>) {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const { revalidate } = useRevalidator()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<null | string>(null)

  // Said under the controls, which go back to what the account still has
  async function change(form: { role?: string; username?: string }) {
    setBusy(true)
    setError(null)
    try {
      await client.users[':id'].$patch({ form, param: { id: user.id } })
      await mutate({ endpoint: 'users', method: 'get' })
    } catch (error) {
      setError(messageOf(error, t('error.unknown')))
    } finally {
      setBusy(false)
    }
  }

  async function removePicture() {
    setBusy(true)
    setError(null)
    try {
      await client.users[':id'].avatar.$delete({ param: { id: user.id } })
      await mutate({ endpoint: 'users', method: 'get' })
      // One's own picture shows in the menu too
      if (own) {
        await revalidate()
      }
    } catch (error) {
      setError(messageOf(error, t('error.unknown')))
    } finally {
      setBusy(false)
    }
  }

  async function handleRename(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const username = new FormData(event.currentTarget).get('username')?.toString().trim() ?? ''
    if (username && username !== user.username) {
      await change({ username })
    }
  }

  return (
    <div className='flex flex-col gap-4 lg:max-w-xl'>
      <form className='flex items-end gap-2' onSubmit={handleRename}>
        <label className='min-w-0 flex-1'>
          <div className='mb-2 text-sm font-medium'>{t('auth.username')}</div>
          {/* Keyed by the name, so the box shows the new one once it's saved */}
          <TextField.Root
            autoComplete='off'
            defaultValue={user.username}
            key={user.username}
            name='username'
            // Typing again puts away what was said about the last name tried
            onChange={() => setError(null)}
            required
            size='2'
            title={t('auth.usernameRule')}
            {...usernameRule}
          >
            <TextField.Slot>
              <span className='icon-[mdi--user-card-details]' />
            </TextField.Slot>
          </TextField.Root>
        </label>
        <Button disabled={busy} type='submit' variant='soft'>
          <span className='icon-[mdi--rename]' />
          {t('auth.rename')}
        </Button>
      </form>

      {/* A picture the account added, which an admin may take away */}
      {user.avatarFileId ? (
        <div className='flex items-center gap-3'>
          <UserAvatar
            className='size-10 bg-(--accent-9) text-base text-white'
            fileId={user.avatarFileId}
            name={user.username}
          />
          <Button disabled={busy} onClick={removePicture} type='button' variant='soft'>
            <span className='icon-[mdi--delete]' />
            {t('profile.removePicture')}
          </Button>
        </div>
      ) : null}

      {/* The owner stays an admin */}
      {user.isSuper || own ? null : (
        <RolePicker disabled={busy} onValueChange={(role) => change({ role })} value={user.role} />
      )}

      {error ? (
        <Text as='p' color='red' role='alert' size='2'>
          {error}
        </Text>
      ) : null}
    </div>
  )
}
