import { clsx } from 'clsx'
import type { PropsWithChildren } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useMatch } from 'react-router'
import { metadata } from '#@/constants/metadata.ts'
import { Logo } from '#@/pages/components/logo.tsx'
import { usePageTitle } from '#@/pages/library/hooks/use-library-data.ts'
import { useFollowTouchControls } from '#@/pages/library/hooks/use-touch-controls.ts'
import { routes } from '#@/pages/routes.ts'
import { useCrossOriginIsolatedNavigation } from '../../hooks/use-cross-origin-isolated-navigation.ts'
import { useFocusRestoration } from '../../hooks/use-focus-restoration.ts'
import { useSearchFromAddress } from '../../hooks/use-library-search.ts'
import { useUploadPendingSaves } from '../../hooks/use-upload-pending-saves.ts'
import { useWarnBeforeLeavingUpload } from '../../hooks/use-uploads.ts'
import { useViewport } from '../../hooks/use-viewport.ts'
import { Notice } from '../notice.tsx'
import { PendingMask } from '../pending-mask.tsx'
import { FocusIndicator } from './focus-indicator.tsx'
import { LayoutHeader } from './layout-header/layout-header.tsx'
import { LayoutMain } from './layout-main.tsx'
import '../../utils/nostalgist.ts'
import { LayoutMenu } from './layout-menu/layout-menu.tsx'
import { PhoneNavBar } from './phone-nav-bar.tsx'
import { PhoneSearchScreen } from './phone-search/phone-search-screen.tsx'
import { useSearchShortcut } from './search-field.tsx'
import { SidebarContainer } from './sidebar-container.tsx'
import { SettingsSidebar } from './sidebar-links/settings-sidebar.tsx'
import { SidebarConsolesHeading } from './sidebar-links/sidebar-consoles-heading.tsx'
import { SidebarLinks } from './sidebar-links/sidebar-links.tsx'
import { StatusBar } from './status-bar.tsx'

function getPostfixedTitle(title: string) {
  return title ? `${title} - ${metadata.title}` : metadata.title
}

export default function LibraryLayout({ children }: Readonly<PropsWithChildren>) {
  const { t } = useTranslation()
  const pageTitle = usePageTitle()
  useUploadPendingSaves()
  useWarnBeforeLeavingUpload()
  const { isLargeScreen } = useViewport()
  // Whether key hints show, by whether the page is being used by touch or with keys
  useFollowTouchControls()
  // With the settings open the sidebar lists their sections in place of the library's pages and consoles
  const inSettings = Boolean(useMatch(`${routes.librarySettings}/*`))
  const inJoin = Boolean(useMatch(routes.libraryJoin))
  const inProfile = Boolean(useMatch(routes.libraryProfile))
  // These have no loader to name them
  const ownTitle =
    (inSettings && t('nav.settings')) || (inJoin && t('nav.joinGame')) || (inProfile && t('profile.title'))
  const title = ownTitle || pageTitle

  useFocusRestoration()
  useCrossOriginIsolatedNavigation()
  useSearchFromAddress()
  useSearchShortcut()

  return (
    <>
      <title>{getPostfixedTitle(title)}</title>

      <div className={clsx('library-layout flex min-h-screen flex-col bg-(--color-background)')}>
        <LayoutHeader />

        <SidebarContainer>
          {/* The menu sits beside the logo, large and one press up from search. The logo's middle lines up with the icons below */}
          <div className='flex items-center justify-between pr-1 pb-4 pl-0.5' data-sn-section=''>
            <Link
              className='-m-1 flex items-center gap-2 rounded p-1 font-bold transition-opacity hover:opacity-80'
              data-sn-skip=''
              to={routes.libraryHome}
            >
              <Logo height='32' width='32' />
              <span className='font-serif font-semibold'>{metadata.title}</span>
            </Link>
            {isLargeScreen ? <LayoutMenu large /> : null}
          </div>
          {inSettings ? (
            <SettingsSidebar />
          ) : (
            <>
              <SidebarLinks part='pinned' />
              <SidebarConsolesHeading />
              {/* The page's own scroll bar, in a gutter of its own beside the consoles, so it never covers their game
                  counts. Scrolled to the end, the last console stops clear of the window's edge: level with the main
                  panel's, above the status bar, on a large screen */}
              <div
                className='-mr-2.5 min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto pb-4 lg:pb-12'
                data-scroll-bar='y'
              >
                <SidebarLinks part='rest' />
              </div>
            </>
          )}
        </SidebarContainer>

        <LayoutMain>{children}</LayoutMain>

        <div className='top-0 right-0 left-72 z-11 hidden h-4 bg-(--accent-9) lg:fixed lg:block' />
        <div className='inset-y-0 right-0 z-11 hidden h-full w-4 bg-(--accent-9) lg:fixed lg:block' />
        <StatusBar />
        <PhoneNavBar />
      </div>

      <FocusIndicator />
      <PhoneSearchScreen />

      <PendingMask />
      <Notice />
    </>
  )
}
