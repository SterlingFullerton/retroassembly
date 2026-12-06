import { DropdownMenu } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useGlobalLoaderData } from '#@/pages/hooks/use-global-loader-data.ts'
import { routes } from '#@/pages/routes.ts'
import { useViewport } from '../../../hooks/use-viewport.ts'
import { getSettingsPath, useSettingsOrigin } from '../../../settings/sections.ts'
import { AboutDialog } from './about-dialog.tsx'
import { LogoutDialog } from './logout-dialog.tsx'
import { ThemeMenuItem } from './theme-menu-item.tsx'

// The large dialog isn't needed to browse the library, so its code is fetched when it's first opened
const DeviceStorageDialog = lazy(async () => {
  const { DeviceStorageDialog } = await import('./device-storage-dialog.tsx')
  return { default: DeviceStorageDialog }
})

/**
 * The account's menu, opened from the user's initial: their account, joining a game, settings, device storage, about,
 * theme and log out. `large` is a large initial: in the phone's red bar, like search beside it, and in the sidebar
 */
export function LayoutMenu({ large = false }: Readonly<{ large?: boolean }>) {
  const { t } = useTranslation()
  const { currentUser } = useGlobalLoaderData()
  const username = currentUser && 'username' in currentUser ? currentUser.username : ''
  const navigate = useNavigate()
  const { linkState } = useSettingsOrigin()
  const { isLargeScreen } = useViewport()

  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false)
  const [aboutDialogOpen, setAboutDialogOpen] = useState(false)
  const [storageDialogOpen, setStorageDialogOpen] = useState(false)
  const [storageDialogOpened, setStorageDialogOpened] = useState(false)
  if (storageDialogOpen && !storageDialogOpened) {
    setStorageDialogOpened(true)
  }

  // The settings are a page, which goes back to where it was opened from
  async function handleClickSettings() {
    await navigate(getSettingsPath(), { state: linkState })
  }

  async function handleClickAccount() {
    await navigate(getSettingsPath('account'), { state: linkState })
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
            className={clsx(
              'group grid shrink-0 place-items-center rounded-full transition-colors hover:bg-white/10',
              large ? 'size-10' : 'size-8',
            )}
            title={t('common.account')}
            type='button'
          >
            {/* Ringed while its menu is open */}
            <span
              className={clsx(
                'grid place-items-center rounded-full bg-white font-semibold text-(--accent-9) uppercase ring-white ring-offset-2 ring-offset-(--accent-9) group-data-[state=open]:ring-2',
                large ? 'size-8 text-sm' : 'size-6 text-xs',
              )}
            >
              {username.trim().charAt(0) || <span className='icon-[mdi--account]' />}
            </span>
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Content
          // In the sidebar it opens over the page beside it; on a phone, in from the screen's edge
          align={isLargeScreen ? 'start' : 'end'}
          className='min-w-64'
          variant='solid'
        >
          {/* Who's signed in, and the way to their account */}
          <DropdownMenu.Item className='h-auto! gap-3! py-2!' onClick={handleClickAccount}>
            <span className='grid size-8 shrink-0 place-items-center rounded-full bg-(--accent-9) text-sm font-semibold text-white uppercase'>
              {username.trim().charAt(0) || <span className='icon-[mdi--account]' />}
            </span>
            <span className='flex min-w-0 flex-1 flex-col'>
              {username ? <span className='max-w-48 truncate font-semibold'>{username}</span> : null}
              <span className={clsx({ 'text-xs opacity-70': username })}>{t('auth.accountSettings')}</span>
            </span>
            <span className='icon-[mdi--chevron-right] size-5 opacity-70' />
          </DropdownMenu.Item>
          <DropdownMenu.Separator />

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

      <LogoutDialog onOpenChange={setLogoutDialogOpen} open={logoutDialogOpen} />
      <AboutDialog onOpenChange={setAboutDialogOpen} open={aboutDialogOpen} />
      {/* Fetched when first opened, then kept, so closing still animates */}
      {storageDialogOpened ? (
        <Suspense fallback={null}>
          <DeviceStorageDialog onOpenChange={setStorageDialogOpen} open={storageDialogOpen} />
        </Suspense>
      ) : null}
    </>
  )
}
