import { Button, DropdownMenu, HoverCard } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { noop } from 'es-toolkit'
import type { TFunction } from 'i18next'
import { type MouseEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { generatePath, useLoaderData, useLocation, useNavigate } from 'react-router'
import { platformMap } from '#@/constants/platform.ts'
import { DolphinStartError, DolphinUnsupportedError } from '#@/emulator/dolphin/game.ts'
import { getLinkedKind } from '#@/emulator/linked-ds/kinds.ts'
import { useLaunchButton } from '#@/pages/library/atoms.ts'
import { useFocusIndicator } from '#@/pages/library/hooks/use-focus-indicator.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { DownloadError } from '#@/pages/library/utils/download.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import type { LoadingProgress } from '#@/pages/library/utils/loading-progress.ts'
import { routes } from '#@/pages/routes.ts'
import { formatBytes } from '#@/utils/client/format-bytes.ts'
import { onFullscreenChange, wantsGameFullscreen } from '#@/utils/client/fullscreen.ts'
import { needsCrossOriginIsolation } from '#@/utils/isomorphic/cross-origin-isolation.ts'
import { InGameSave } from '../../platform/rom/components/in-game-save.tsx'
import { LaunchButton, type LaunchButtonProgress } from '../../platform/rom/components/launch-button.tsx'
import { type Snapshot, Snapshots } from '../../platform/rom/components/snapshots.tsx'
import { EmulatorSessionProvider } from '../emulator-portal/emulator-session-provider.tsx'
import { GamePortal } from '../emulator-portal/game-portal.tsx'
import { useLaunchSession } from '../emulator-portal/launch-session.ts'
import { BioseMissingMessage } from './biose-missing-message.tsx'
import { OnDeviceLine } from './on-device-line.tsx'
import { useCanHostLinked } from './use-can-host-linked.ts'
import { useServerStart } from './use-server-start.ts'

const isAppleMobile = /iphone|ipad|ipod/iu.test(navigator.userAgent)
const isChromeLike = /chrome/iu.test(navigator.userAgent)
const isMacLike = /macintosh/iu.test(navigator.userAgent)
const isAppleMobileDesktopMode =
  !isChromeLike && isMacLike && /safari/iu.test(navigator.userAgent) && screen.height <= 1366
const mayNeedsUserInteraction = isAppleMobile || isAppleMobileDesktopMode

function subscribeNever() {
  return noop
}

/**
 * Continue and Start for a game. On the game's page (`saves`), its snapshots and its own save follow, and a snapshot
 * picked there continues the game from it
 */
export function GameButtons({
  beforeSaves,
  compact = false,
  saves = false,
  stretch = false,
}: Readonly<{ beforeSaves?: ReactNode; compact?: boolean; saves?: boolean; stretch?: boolean }>) {
  return (
    <EmulatorSessionProvider>
      <div>
        <GameButtonsContent beforeSaves={beforeSaves} compact={compact} saves={saves} stretch={stretch} />
      </div>
    </EmulatorSessionProvider>
  )
}

function GameButtonsContent({
  beforeSaves,
  compact,
  saves,
  stretch,
}: Readonly<{ beforeSaves?: ReactNode; compact: boolean; saves: boolean; stretch: boolean }>) {
  const { discs, rom, startFromSave, state } = useLoaderData()
  const { i18n, t } = useTranslation()
  const {
    error: prepareError,
    isDownloading,
    isPreparing,
    launch,
    loadingProgress,
    prepare,
    startWithFriends,
    warmUp,
  } = useLaunchSession()
  const linkable = useCanHostLinked(rom.platform)
  // Which button was pressed, while its game loads, and whether it's taken long enough to show how far it's got.
  // Loads under half a second show nothing, so a small game doesn't flash anything up
  const [pressed, setPressed] = useState<'continue' | 'start'>()
  // Continue and Start, found again when the page goes fullscreen: each is drawn anew as it starts showing progress
  const buttonsRef = useRef<HTMLDivElement>(null)
  const [progressShown, setProgressShown] = useState(false)
  const [launchError, setLaunchError] = useState<unknown>()
  // On the game's page: the one button, Continue or Start, which Start fresh in its menu shows its progress on
  const mainButton = useRef<HTMLButtonElement>(null)
  const server = useServerStart(rom, saves)
  const error = prepareError ?? launchError
  useEffect(() => {
    if (!pressed) {
      return
    }
    const timer = setTimeout(() => setProgressShown(true), 500)
    return () => clearTimeout(timer)
  }, [pressed])

  async function launchFrom(button: 'continue' | 'start', withState: boolean, from?: Snapshot) {
    setPressed(button)
    setLaunchError(undefined)
    try {
      await launch({ from, withState })
    } catch (error) {
      setLaunchError(error)
    } finally {
      setPressed(undefined)
      setProgressShown(false)
    }
  }

  function describe(progress: LoadingProgress): LaunchButtonProgress {
    if (progress.step === 'starting') {
      return { detail: t('emulator.almostThere'), label: t('emulator.starting') }
    }
    const values = {
      loaded: formatBytes(progress.loaded ?? 0, i18n.language),
      total: progress.total === undefined ? '' : formatBytes(progress.total, i18n.language),
    }
    const detail =
      progress.total === undefined
        ? t(`emulator.loadingStepSoFar.${progress.step}`, values)
        : t(`emulator.loadingStep.${progress.step}`, values)
    return { detail, fraction: progress.fraction, label: t('emulator.loading') }
  }
  const progress = progressShown ? describe(loadingProgress) : undefined
  const [, setLaunchButton] = useLaunchButton()
  const { syncStyle } = useFocusIndicator()
  const { preference } = usePreference()

  const { bioses } = preference.emulator.platform[rom.platform]

  // A game whose emulator runs on several threads (the PSP's) only starts on its own page, which is cross-origin isolated.
  // From anywhere else, Start opens that page; on it, a browser that couldn't isolate it is told so
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const gamePage = generatePath(routes.libraryPlatformRom, { fileName: rom.fileName, platform: rom.platform })
  const needsIsolation = needsCrossOriginIsolation(gamePage)
  const isolated = useSyncExternalStore(
    subscribeNever,
    () => globalThis.crossOriginIsolated,
    () => true,
  )
  const awayFromGamePage = needsIsolation && !needsCrossOriginIsolation(pathname)
  const cannotIsolate = needsIsolation && !awayFromGamePage && !isolated

  const expectedBioses = platformMap[rom.platform].bioses
  const missingBioses = expectedBioses?.filter(
    (bios) => bios.required && !bioses?.some((b) => b.fileName === bios.name),
  )

  function handleClickCommon(event: MouseEvent<HTMLButtonElement>) {
    pressButton(event.currentTarget)
  }

  // The button the game starts from, which shows how far it's got
  function pressButton(button: HTMLButtonElement | null) {
    if (button) {
      setLaunchButton(button)
      button.blur()
      syncStyle()
      // The page goes fullscreen as the game starts loading, which can leave it showing the top of the page; the button,
      // with how far the download has got, is brought back into view
      if (wantsGameFullscreen(preference.emulator.fullscreen)) {
        onFullscreenChange(() => buttonsRef.current?.scrollIntoView({ block: 'center' }), { once: true })
      }
    }
  }

  // A snapshot picked on the game's page continues the game from it, as Continue does from the newest
  async function handlePickSnapshot(snapshot: Snapshot, event: MouseEvent<HTMLButtonElement>) {
    if (isPreparing || (mayNeedsUserInteraction && !event?.clientX && !event?.clientY)) {
      return
    }
    handleClickCommon(event)
    await launchFrom('continue', true, snapshot)
  }

  async function handleClickContinue(event: MouseEvent<HTMLButtonElement>) {
    if (isPreparing || (mayNeedsUserInteraction && !event?.clientX && !event?.clientY)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }

    if (awayFromGamePage) {
      await navigate(gamePage)
      return
    }
    handleClickCommon(event)
    await launchFrom('continue', true)
  }

  async function handleClickStart(event: MouseEvent<HTMLButtonElement>) {
    if (isPreparing || (mayNeedsUserInteraction && !event?.clientX && !event?.clientY)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (awayFromGamePage) {
      await navigate(gamePage)
      return
    }
    handleClickCommon(event)
    await launchFrom('start', false)
  }

  // A choice in the menu beside Continue
  async function handleSelectWay(way: string) {
    if (way === 'play-on-server') {
      await server.start()
    } else if (way === 'play-with-friend') {
      await server.start({ linked: true })
    } else if (way === 'play-with-friends') {
      await playWithFriends()
    } else if (way === 'play-continue') {
      await continueFromMenu()
    } else {
      await startFresh()
    }
  }

  // Continue, from the menu where Start is the button: the game continues from its newest snapshot, with its progress on
  // Start
  async function continueFromMenu() {
    if (isPreparing) {
      return
    }
    if (awayFromGamePage) {
      await navigate(gamePage)
      return
    }
    pressButton(mainButton.current)
    await launchFrom('continue', true)
  }

  // Play with friends, from the menu: the game starts linked on this device, with its progress on the button, and is
  // listed in Join a game for friends to join, each on a console of their own
  async function playWithFriends() {
    if (isPreparing) {
      return
    }
    pressButton(mainButton.current)
    setPressed('start')
    setLaunchError(undefined)
    try {
      await startWithFriends()
    } catch (error) {
      setLaunchError(error)
    } finally {
      setPressed(undefined)
      setProgressShown(false)
    }
  }

  // Start fresh, from the menu beside Continue: the game starts as Start starts it, with its progress on Continue
  async function startFresh() {
    if (isPreparing) {
      return
    }
    if (awayFromGamePage) {
      await navigate(gamePage)
      return
    }
    pressButton(mainButton.current)
    await launchFrom('start', false)
  }

  // The game starts downloading as soon as the player reaches for Start with a mouse or finger, so it's usually ready by
  // the time it's pressed. Focus doesn't count: Start is focused as soon as the page opens
  const warmUpHandlers = awayFromGamePage ? {} : { onPointerDown: warmUp, onPointerEnter: warmUp }

  async function handleClickRetry() {
    setLaunchError(undefined)
    if (!isPreparing) {
      await prepare()
    }
  }

  // How starting on the server is going, said to a screen reader too: a live region that stays, whose words change
  const serverStatus = (
    <div aria-live='polite' className='flex flex-col gap-1.5 empty:hidden'>
      {server.starting ? <p className='text-sm opacity-70'>{t('nasGames.starting')}</p> : null}
      {server.failure === undefined ? null : (
        <p className='text-sm text-(--red-11)' data-testid='play-on-server-failure' role='alert'>
          {t('nasGames.failed')} <span className='[overflow-wrap:anywhere] opacity-70'>{server.failure}</span>
        </p>
      )}
    </div>
  )

  // The game's snapshots and own save, on its page. They stay when the game can't be played here, for downloading
  const savesShown = saves ? (
    <>
      <OnDeviceLine discs={discs} rom={rom} />
      {beforeSaves}
      <Snapshots
        disabled={isPreparing || Boolean(missingBioses?.length) || cannotIsolate}
        onPick={handlePickSnapshot}
      />
      <InGameSave />
    </>
  ) : null

  if (missingBioses?.length) {
    return (
      <>
        <BioseMissingMessage bioses={missingBioses} platform={rom.platform} />
        {savesShown}
      </>
    )
  }

  // Starting on the server, and playing with a friend there, under a message saying the game can't be played here:
  // what these ways are for
  const serverWays =
    server.available || server.linkable ? (
      <div className='flex flex-col gap-1.5'>
        <div className='flex flex-wrap gap-2'>
          {server.available ? (
            <Button
              data-testid='play-on-server'
              disabled={server.starting}
              onClick={() => server.start()}
              size='2'
              type='button'
            >
              <span className={server.starting ? 'icon-[svg-spinners--180-ring]' : 'icon-[mdi--server]'} />
              {t('nasGames.startOnServer')}
            </Button>
          ) : null}
          {server.linkable ? (
            <Button
              data-testid='play-with-friend'
              disabled={server.starting}
              onClick={() => server.start({ linked: true })}
              size='2'
              type='button'
              variant='outline'
            >
              <span className='icon-[mdi--account-multiple]' />
              {t('nasGames.withFriend')}
            </Button>
          ) : null}
        </div>
        {serverStatus}
      </div>
    ) : null

  if (cannotIsolate) {
    return (
      <>
        <div className='flex min-h-16 w-full items-center justify-center gap-2 rounded-lg bg-(--accent-3) p-3 lg:w-80'>
          <span className='icon-[mdi--warning-decagram] shrink-0' />
          <span className='text-sm opacity-60'>
            {t('error.browserCannotRunPlatform', { platform: t(platformMap[rom.platform].displayNameI18nKey) })}
          </span>
        </div>
        {serverWays}
        {savesShown}
      </>
    )
  }

  if (!isPreparing && error) {
    return (
      <>
        <div className='flex min-h-16 w-full items-center justify-center gap-2 rounded-lg bg-(--accent-3) px-3 py-2 lg:w-80'>
          <span className='icon-[mdi--warning-decagram] shrink-0' />
          <span className='min-w-0 text-sm'>
            <span className='opacity-60'>{startErrorText(error, t)}</span>
            {/* What went wrong, in the browser's or the emulator's own words: for whoever looks into it. The Dolphin
                player's says what the app's words say already, so it's left to the console */}
            {error instanceof Error &&
            error.message &&
            !(error instanceof DownloadError) &&
            !(error instanceof DolphinStartError) &&
            !(error instanceof DolphinUnsupportedError) ? (
              <span className='block text-xs [overflow-wrap:anywhere] opacity-60' data-testid='start-error-reason'>
                {error.message}
              </span>
            ) : null}
          </span>
          <Button onClick={handleClickRetry} size='1' type='button'>
            <span className='icon-[mdi--reload]' />
            {t('common.retry')}
          </Button>
        </div>
        {serverWays}
        {savesShown}
      </>
    )
  }

  // Start as a square beside Continue. While it shows how far its game has got, it has its usual share for the words
  const startIconOnly = compact && Boolean(state) && !(pressed === 'start' && progress)

  // What Continue shows: its icon, its name, and the snapshot it continues from
  const continueContent = state ? (
    <>
      <span
        className={clsx(
          compact ? 'absolute left-3' : 'absolute left-10',
          isPreparing || isDownloading
            ? 'icon-[svg-spinners--180-ring]'
            : ['size-6', mayNeedsUserInteraction ? 'icon-[mdi--gesture-touch]' : 'icon-[mdi--arrow-u-right-top-bold]'],
        )}
      />
      {/* Compact, the name is centred in the room between the icon and the save's picture, so it never runs under it */}
      <span className={clsx('flex-1 truncate font-semibold', compact ? 'pr-8 pl-6 text-base lg:text-lg' : 'text-2xl')}>
        {t('common.continue')}
      </span>
      <HoverCard.Root>
        <HoverCard.Trigger>
          <img
            alt={t('common.state')}
            className={clsx(
              'absolute rounded border-2 border-white bg-neutral-200 object-cover shadow',
              compact ? 'right-1.5 size-7' : 'right-3 size-10',
            )}
            src={getFileUrl(state.thumbnailFileId)}
          />
        </HoverCard.Trigger>
        <HoverCard.Content align='center' hideWhenDetached side='top' size='1'>
          <img
            alt={t('common.state')}
            className='size-48 cursor-pointer rounded-lg border-2 border-white bg-black object-contain shadow'
            src={getFileUrl(state.thumbnailFileId)}
          />
        </HoverCard.Content>
      </HoverCard.Root>
    </>
  ) : null

  function startContent(iconOnly: boolean) {
    return (
      <>
        <span
          className={clsx(
            compact ? 'absolute left-3' : 'absolute left-10',
            isPreparing || isDownloading
              ? 'icon-[svg-spinners--180-ring]'
              : ['size-6', mayNeedsUserInteraction ? 'icon-[mdi--gesture-touch]' : 'icon-[mdi--play]'],
          )}
        />
        <span
          className={clsx(
            'flex-1 truncate font-semibold',
            compact ? 'pl-6 text-base lg:text-lg' : 'text-2xl',
            iconOnly && 'max-lg:sr-only',
          )}
        >
          {t('emulator.start')}
        </span>
      </>
    )
  }

  const buttons = (
    <div
      ref={buttonsRef}
      className={clsx(
        'flex w-full',
        compact
          ? // Continue takes the row. Beside it, until a wide screen, Start is a square with only its icon, so Continue's
            // name is never cut short; from there Start has its name and its usual share
            'flex-row gap-2 lg:gap-3 [&>button:first-of-type:not(:last-of-type)]:flex-[3] [&>button:last-of-type]:flex-[2]'
          : 'flex-col gap-4 xl:flex-row',
      )}
    >
      {state ? (
        <LaunchButton
          compact={compact}
          stretch={stretch}
          disabled={isPreparing}
          onClick={handleClickContinue}
          progress={pressed === 'continue' ? progress : undefined}
          {...warmUpHandlers}
        >
          {continueContent}
        </LaunchButton>
      ) : null}

      <LaunchButton
        compact={compact}
        stretch={stretch}
        disabled={isPreparing}
        iconOnly={startIconOnly}
        onClick={handleClickStart}
        progress={pressed === 'start' ? progress : undefined}
        title={startIconOnly ? t('emulator.start') : undefined}
        variant={state ? 'outline' : 'solid'}
        {...warmUpHandlers}
      >
        {startContent(startIconOnly)}
      </LaunchButton>

      <GamePortal />
    </div>
  )

  // On the game's page, one button: Continue, or Start for a game with no snapshot, with an arrow beside it for the
  // other ways to play: starting fresh, and starting on the server. Where the game's own save is newer than its newest
  // snapshot, as after playing it on the server, Start is the button, from that save, and Continue is in the menu: the
  // snapshot would put the game back to before it
  const continueFirst = Boolean(state) && !startFromSave
  const ways = [
    ...(state && continueFirst
      ? [
          {
            detail: t('pauseMenu.onThisDevice'),
            icon: 'icon-[mdi--play]',
            label: t('emulator.startFresh'),
            testId: 'play-start-fresh',
          },
        ]
      : []),
    ...(state && !continueFirst
      ? [
          {
            detail: t('gameButtons.continueOlder'),
            icon: 'icon-[mdi--arrow-u-right-top-bold]',
            label: t('common.continue'),
            testId: 'play-continue',
          },
        ]
      : []),
    ...(server.available
      ? [
          {
            detail: t('nasGames.tooHeavy'),
            icon: 'icon-[mdi--server]',
            label: t('nasGames.startOnServer'),
            testId: 'play-on-server',
          },
        ]
      : []),
    ...(linkable
      ? [
          {
            detail: t(getLinkedKind(rom.platform)?.noteI18nKey ?? 'gameButtons.playWithFriendsNote'),
            icon: 'icon-[mdi--account-multiple-plus]',
            label: t('gameButtons.playWithFriends'),
            testId: 'play-with-friends',
          },
        ]
      : []),
    ...(server.linkable
      ? [
          {
            detail: t('nasGames.withFriendNote'),
            icon: 'icon-[mdi--account-multiple]',
            label: t('nasGames.withFriend'),
            testId: 'play-with-friend',
          },
        ]
      : []),
  ]
  const busy = isPreparing || server.starting

  const split = (
    <div className='flex w-full flex-col gap-1.5'>
      <div className={clsx('flex w-full', stretch ? 'sm:max-w-96' : 'lg:w-96')} ref={buttonsRef}>
        <LaunchButton
          compact={compact}
          data-testid={continueFirst ? 'play-continue' : 'play-start'}
          disabled={busy}
          joined={ways.length > 0}
          onClick={continueFirst ? handleClickContinue : handleClickStart}
          progress={pressed ? progress : undefined}
          ref={mainButton}
          {...warmUpHandlers}
        >
          {continueFirst ? continueContent : startContent(false)}
        </LaunchButton>
        {ways.length > 0 ? (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger disabled={busy}>
              <button
                aria-label={t('emulator.moreWaysToPlay')}
                className={clsx(
                  'flex w-12 shrink-0 items-center justify-center rounded-r-(--radius-4) border-l border-white/25 bg-(--accent-9) text-white transition-[filter] hover:brightness-110 disabled:opacity-50',
                  compact ? 'h-12' : 'h-16',
                )}
                data-focus-solid
                data-sn-enabled
                data-testid='play-more'
                type='button'
              >
                <span
                  className={
                    server.starting ? 'icon-[svg-spinners--180-ring] size-5' : 'icon-[mdi--chevron-down] size-6'
                  }
                />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align='end' size='2'>
              {ways.map((way) => (
                <DropdownMenu.Item
                  className='h-auto! py-2'
                  data-testid={way.testId}
                  key={way.testId}
                  onSelect={() => handleSelectWay(way.testId)}
                >
                  <span className={clsx('size-5 shrink-0', way.icon)} />
                  <span className='flex flex-col leading-tight'>
                    <span className='font-medium'>{way.label}</span>
                    <span className='text-xs opacity-70'>{way.detail}</span>
                  </span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        ) : null}
        <GamePortal />
      </div>
      {serverStatus}
    </div>
  )

  return (
    <>
      {saves ? split : buttons}
      {savesShown}
    </>
  )
}

/** What a failed start is said to be: a game whose file isn't on the server, a download, or the emulator */
function startErrorText(error: unknown, t: TFunction) {
  // The GameCube's and Wii's player: a browser without what it needs, or the player stopping
  if (error instanceof DolphinUnsupportedError) {
    return t('error.dolphinUnsupported')
  }
  if (error instanceof DolphinStartError) {
    return error.boot ? t('error.dolphinBootFailed') : t('error.dolphinStopped')
  }
  if (!(error instanceof DownloadError)) {
    return t('error.failedToLoadEmulator')
  }
  if (error.kind === 'game' && error.status === 404) {
    return t('error.gameFileMissing')
  }
  return t(`error.failedToDownload.${error.kind}`)
}
