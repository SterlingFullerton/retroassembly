import { DropdownMenu } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { lazy, Suspense, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { defaultRedirectTo } from '#@/constants/auth.ts'
import { SwitchAccountDialog } from '#@/pages/components/switch-account-dialog.tsx'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { useSwitchAccount } from '#@/pages/hooks/use-switch-account.ts'
import { UserAvatar } from '#@/pages/library/components/user-avatar.tsx'
import { routes } from '#@/pages/routes.ts'
import { useViewport } from '../../../hooks/use-viewport.ts'
import { getSettingsPath, useSettingsOrigin } from '../../../settings/sections.ts'
import { focus } from '../../../utils/spatial-navigation.ts'
import { AboutDialog } from './about-dialog.tsx'
import { AccountMenuItems } from './account-menu-items.tsx'
import { AddAccountDialog } from './add-account-dialog.tsx'
import { LogoutDialog } from './logout-dialog.tsx'
import { ThemeMenuItem } from './theme-menu-item.tsx'

// The large dialog isn't needed to browse the library, so its code is fetched when it's first opened
const DeviceStorageDialog = lazy(async () => {
  const { DeviceStorageDialog } = await import('./device-storage-dialog.tsx')
  return { default: DeviceStorageDialog }
})

/**
 * The account's menu, opened from the user's initial: their profile, the other accounts signed in on this browser,
 * joining a game, settings, device storage, about, theme and log out. `large` is a large initial: in the phone's red bar, like search beside it, and in the sidebar
 */
export function LayoutMenu({ large = false }: Readonly<{ large?: boolean }>) {
  const { t } = useTranslation()
  const { currentUser } = useGlobalLoaderData()
  const username = currentUser && 'username' in currentUser ? currentUser.username : ''
  const avatarFileId = currentUser && 'avatarFileId' in currentUser ? currentUser.avatarFileId : undefined
  const navigate = useNavigate()
  const { linkState } = useSettingsOrigin()
  const { isLargeScreen } = useViewport()

  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false)
  const [aboutDialogOpen, setAboutDialogOpen] = useState(false)
  const [addAccountDialogOpen, setAddAccountDialogOpen] = useState(false)
  const { asked, close: closeSwitchDialog, switchTo } = useSwitchAccount(defaultRedirectTo)
  const [storageDialogOpen, setStorageDialogOpen] = useState(false)
  const [storageDialogOpened, setStorageDialogOpened] = useState(false)
  if (storageDialogOpen && !storageDialogOpened) {
    setStorageDialogOpened(true)
  }

  // The settings are a page, which goes back to where it was opened from
  // A dialog opened from the menu hands the focus back to the account button when it closes, rather than to the menu's
  // item, which is gone by then
  const accountButton = useRef<HTMLButtonElement>(null)
  function focusAccountButton(event: Event) {
    event.preventDefault()
    focus(accountButton.current)
  }

  async function handleClickSettings() {
    await navigate(getSettingsPath(), { state: linkState })
  }

  async function handleClickProfile() {
    await navigate(routes.libraryProfile)
  }

  // A guest's way in to a game someone is sharing: always here, where it's found on a phone as on a computer
  async function handleClickJoin() {
    await navigate(routes.libraryJoin)
  }

  return (
    <>
      <DropdownMenu.Root>
        {/* Down moves on to what's under the button rather than opening the menu; Enter and Space open it */}
        <DropdownMenu.Trigger
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
            }
          }}
        >
          <button
            aria-label={t('common.account')}
            ref={accountButton}
            className={clsx(
              'group grid shrink-0 place-items-center rounded-full transition-colors hover:bg-white/10',
              large ? 'size-10' : 'size-8',
            )}
            title={t('common.account')}
            type='button'
          >
            {/* Ringed while its menu is open */}
            <UserAvatar
              className={clsx(
                'bg-white text-(--accent-9) ring-white ring-offset-2 ring-offset-(--accent-9) group-data-[state=open]:ring-2',
                large ? 'size-8 text-sm' : 'size-6 text-xs',
              )}
              fileId={avatarFileId}
              name={username}
            />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Content
          // In the sidebar it opens over the page beside it; on a phone, in from the screen's edge
          align={isLargeScreen ? 'start' : 'end'}
          className='min-w-64'
          variant='solid'
        >
          {/* Who's signed in, and the way to their profile */}
          <DropdownMenu.Item className='h-auto! gap-3! py-2!' onClick={handleClickProfile}>
            <UserAvatar className='size-8 bg-(--accent-9) text-sm text-white' fileId={avatarFileId} name={username} />
            <span className='flex min-w-0 flex-1 flex-col'>
              {username ? <span className='max-w-48 truncate font-semibold'>{username}</span> : null}
              <span className={clsx({ 'text-xs opacity-70': username })}>{t('profile.view')}</span>
            </span>
            <span className='icon-[mdi--chevron-right] size-5 opacity-70' />
          </DropdownMenu.Item>
          <DropdownMenu.Separator />

          <AccountMenuItems onAdd={() => setAddAccountDialogOpen(true)} onSwitch={switchTo} />

          <DropdownMenu.Item onClick={handleClickJoin}>
            <span className='icon-[mdi--account-multiple-plus]' />
            {t('nav.joinGame')}
          </DropdownMenu.Item>

          <DropdownMenu.Item onClick={handleClickSettings}>
            <span className='icon-[mdi--cog]' />
            {t('nav.settings')}
          </DropdownMenu.Item>

          <DropdownMenu.Item onClick={() => setStorageDialogOpen(true)}>
            <span className='icon-[mdi--harddisk]' />
            {t('storage.title')}
          </DropdownMenu.Item>

          <DropdownMenu.Item onClick={() => setAboutDialogOpen(true)}>
            <span className='icon-[mdi--information]' />
            {t('common.about')}
          </DropdownMenu.Item>

          <ThemeMenuItem />

          <DropdownMenu.Separator />

          <DropdownMenu.Item color='red' onClick={() => setLogoutDialogOpen(true)}>
            <span className='icon-[mdi--logout]' />
            {t('auth.logout')}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>

      <LogoutDialog onCloseAutoFocus={focusAccountButton} onOpenChange={setLogoutDialogOpen} open={logoutDialogOpen} />
      <AddAccountDialog
        onCloseAutoFocus={focusAccountButton}
        onOpenChange={setAddAccountDialogOpen}
        open={addAccountDialogOpen}
      />
      <SwitchAccountDialog
        account={asked?.account}
        failure={asked?.failure}
        onClose={closeSwitchDialog}
        onCloseAutoFocus={focusAccountButton}
        redirectTo={defaultRedirectTo}
      />
      <AboutDialog onCloseAutoFocus={focusAccountButton} onOpenChange={setAboutDialogOpen} open={aboutDialogOpen} />
      {/* Fetched when first opened, then kept, so closing still animates */}
      {storageDialogOpened ? (
        <Suspense fallback={null}>
          <DeviceStorageDialog
            onCloseAutoFocus={focusAccountButton}
            onOpenChange={setStorageDialogOpen}
            open={storageDialogOpen}
          />
        </Suspense>
      ) : null}
    </>
  )
}
