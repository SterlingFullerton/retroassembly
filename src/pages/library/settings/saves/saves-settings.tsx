import { Button, IconButton } from '@radix-ui/themes'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { generatePath, Link } from 'react-router'
import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import type { SavedGame } from '#@/api/types.ts'
import { platformMap } from '#@/constants/platform.ts'
import { ConfirmDialog } from '#@/pages/library/components/confirm-dialog.tsx'
import { useRomCover } from '#@/pages/library/hooks/use-rom-cover.ts'
import { useAgo } from '#@/pages/library/platform/rom/components/use-ago.ts'
import { routes } from '#@/pages/routes.ts'
import { formatBytes } from '#@/utils/client/format-bytes.ts'
import { SettingsTitle } from '../settings-title.tsx'
import { GameSnapshots } from './game-snapshots.tsx'
import { keepFocus } from './keep-focus.ts'
import { SaveBackupSettings } from './save-backup-settings.tsx'
import { nameOf } from './saved-game-name.ts'

/** What lists the player's saves: asked again after a restore or a delete */
export const savesKey = { endpoint: 'saves', method: 'get' }

// A game, its three figures, when it was last saved, and what can be done with its saves
const columns = 'lg:grid lg:grid-cols-[minmax(0,1fr)_6rem_6rem_6rem_8rem_10rem] lg:items-center lg:gap-x-4'

/** A figure of a game's saves. On a phone it's named beside it; on a computer the column's heading names it */
function Figure({ label, value }: Readonly<{ label: string; value: number | string }>) {
  return (
    <div className='flex justify-between gap-4 lg:block lg:text-right'>
      <dt className='text-(--gray-11) lg:hidden'>{label}</dt>
      <dd className='tabular-nums'>{value}</dd>
    </div>
  )
}

// How many of a game's newest automatic snapshots a clean-up leaves: KeptAutoSnapshots in the Go server
const keptAutoSnapshots = 3

/** A game's cover, small: its own picture, or its console's stand-in */
function Cover({ game }: Readonly<{ game: SavedGame }>) {
  const { data: cover } = useRomCover(game as never)
  if (!cover?.src) {
    return <span className='size-10 shrink-0 rounded-(--radius-2) bg-(--gray-a4)' />
  }
  return (
    <img
      alt=''
      className={`size-10 shrink-0 rounded-(--radius-2) ${cover.type === 'rom' ? 'object-cover' : 'object-contain'}`}
      loading='lazy'
      src={cover.src}
    />
  )
}

/** Where the focus goes once the button that had it is gone: the same game's row if it's there, else the section */
function inList(game?: SavedGame) {
  const row = game ? document.querySelector(`[data-saves-row="${CSS.escape(game.id)}"]`) : null
  return (
    row?.querySelector<HTMLElement>('a[download]') ??
    document.querySelector<HTMLElement>('[data-testid=saves-list] :is(a, button)') ??
    document.querySelector<HTMLElement>('[data-testid=save-backup] button')
  )
}

/** What's being asked about: all of a game's saves, a game's older snapshots, or every game's older snapshots */
type Asking = { game: SavedGame; kind: 'older' | 'saves' } | { game?: undefined; kind: 'allOlder' }

/**
 * The player's saves: every game they have a save or a snapshot of, with how many and what they take, to download or
 * delete a game at a time; then all of them as a backup. A game that was removed from the library keeps its saves,
 * and they're listed too, so they aren't held against the player unseen
 */
export function SavesSettings() {
  const { i18n, t } = useTranslation()
  const ago = useAgo()
  const { data, mutate } = useSWR(savesKey, () => parseResponse(client.saves.$get()))
  const [asking, setAsking] = useState<Asking>()
  const [failed, setFailed] = useState(false)
  const [managing, setManaging] = useState<SavedGame>()
  // The button that asked to delete: the focus goes back to it when the question is closed
  const asker = useRef<HTMLButtonElement>(null)
  // The game the last question was about, for placing the focus once its button is gone
  const askedGame = useRef<SavedGame>(undefined)

  async function deleteSaves(game: SavedGame) {
    setFailed(false)
    try {
      await parseResponse(client.saves[':rom'].$delete({ param: { rom: game.id } }))
    } catch {
      setFailed(true)
    }
    await mutate()
    keepFocus(() => inList(game))
  }

  async function deleteOlder(game?: SavedGame) {
    setFailed(false)
    try {
      await parseResponse(client.older_snapshots.$delete({ query: game ? { rom: game.id } : {} }))
    } catch {
      setFailed(true)
    }
    await mutate()
    keepFocus(() => inList(game))
  }

  function confirmed() {
    askedGame.current = asking?.game
    if (asking?.kind === 'saves') {
      return deleteSaves(asking.game)
    }
    if (asking) {
      return deleteOlder(asking.game)
    }
  }

  const labels = {
    gameSaves: t('emulator.backupGameSaves'),
    lastSaved: t('saves.lastSaved'),
    size: t('emulator.backupSize'),
    snapshots: t('emulator.backupStates'),
  }
  const used = data ? formatBytes(data.used, i18n.language) : ''
  const older = {
    count: data?.games.reduce((sum, game) => sum + game.olderSnapshots, 0) ?? 0,
    size: data?.games.reduce((sum, game) => sum + game.olderSnapshotsSize, 0) ?? 0,
  }
  // What the question on screen would delete
  const asked =
    asking?.kind === 'older' ? { count: asking.game.olderSnapshots, size: asking.game.olderSnapshotsSize } : older
  const question = {
    allOlder: t('saves.deleteOlderAllTitle'),
    older: t('saves.deleteOlderTitle', { game: asking?.game ? nameOf(asking.game) : '' }),
    saves: t('saves.deleteTitle', { game: asking?.game ? nameOf(asking.game) : '' }),
  }

  // Nothing is drawn until the saves are known: the first control the arrow keys find is then the list's
  if (!data) {
    return null
  }

  return (
    <div className='flex flex-col gap-8'>
      <section data-sn-section='' data-testid='saves-list'>
        {data ? (
          <div className='mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-sm'>
            <div className='min-w-48 flex-1' data-testid='saves-used'>
              {data.quota > 0
                ? t('saves.usedOf', { quota: formatBytes(data.quota, i18n.language), used })
                : t('saves.used', { used })}
              {data.quota > 0 ? (
                <div className='mt-2 h-1.5 max-w-xl overflow-hidden rounded-full bg-(--gray-a4)'>
                  <div
                    className='h-full rounded-full bg-(--accent-9)'
                    style={{ width: `${Math.min(100, (data.used / data.quota) * 100)}%` }}
                  />
                </div>
              ) : null}
            </div>
            {older.count > 0 ? (
              <Button
                data-testid='saves-delete-older'
                onClick={(event) => {
                  asker.current = event.currentTarget
                  setAsking({ kind: 'allOlder' })
                }}
                type='button'
                variant='soft'
              >
                <span className='icon-[mdi--broom]' />
                {t('saves.deleteOlder')}
              </Button>
            ) : null}
          </div>
        ) : null}

        {data?.games.length === 0 ? <div className='text-sm text-(--gray-11)'>{t('saves.none')}</div> : null}

        {data && data.games.length > 0 ? (
          <>
            <div className={`hidden border-b border-(--gray-a5) pb-2 text-xs text-(--gray-11) ${columns}`}>
              <div>{t('saves.game')}</div>
              <div className='text-right'>{labels.gameSaves}</div>
              <div className='text-right'>{labels.snapshots}</div>
              <div className='text-right'>{labels.size}</div>
              <div className='text-right'>{labels.lastSaved}</div>
              <div />
            </div>
            <ul className='divide-y divide-(--gray-a4)'>
              {data.games.map((game) => {
                const consoleName = platformMap[game.platform]
                  ? t(platformMap[game.platform].displayNameI18nKey)
                  : game.platform
                return (
                  <li
                    className={`py-3 text-sm ${columns}`}
                    data-saves-row={game.id}
                    data-testid='saves-game'
                    key={game.id}
                  >
                    <div className='flex min-w-0 items-center gap-3'>
                      <Cover game={game} />
                      <div className='min-w-0'>
                        {game.inLibrary ? (
                          <Link
                            className='block truncate font-semibold hover:underline'
                            data-sn-enabled=''
                            to={generatePath(routes.libraryPlatformRom, {
                              fileName: game.fileName,
                              platform: game.platform,
                            })}
                          >
                            {nameOf(game)}
                          </Link>
                        ) : (
                          <div className='truncate font-semibold'>{nameOf(game)}</div>
                        )}
                        <div className='flex flex-wrap items-center gap-x-2 text-xs text-(--gray-11)'>
                          {consoleName}
                          {game.inLibrary ? null : (
                            <span className='rounded-(--radius-2) bg-(--amber-a3) px-1.5 py-0.5 text-(--amber-11)'>
                              {t('saves.notInLibrary')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <dl className='mt-2 flex flex-col gap-1 lg:contents'>
                      <Figure label={labels.gameSaves} value={game.gameSaves} />
                      <Figure label={labels.snapshots} value={game.snapshots} />
                      <Figure label={labels.size} value={formatBytes(game.size, i18n.language)} />
                      <Figure label={labels.lastSaved} value={ago(game.updatedAt)} />
                    </dl>
                    <div className='mt-2 flex justify-end gap-2 lg:mt-0'>
                      <IconButton asChild title={t('saves.download')} variant='soft'>
                        <a
                          aria-label={t('saves.download')}
                          data-sn-enabled=''
                          download
                          href={`/api/v1/roms/${encodeURIComponent(game.id)}/saves_backup`}
                        >
                          <span className='icon-[mdi--download]' />
                        </a>
                      </IconButton>
                      {game.snapshots > 0 ? (
                        <IconButton
                          aria-label={t('saves.manageSnapshots')}
                          onClick={(event) => {
                            asker.current = event.currentTarget
                            setManaging(game)
                          }}
                          title={t('saves.manageSnapshots')}
                          type='button'
                          variant='soft'
                        >
                          <span className='icon-[mdi--image-multiple]' />
                        </IconButton>
                      ) : null}
                      {game.olderSnapshots > 0 ? (
                        <IconButton
                          aria-label={t('saves.deleteOlder')}
                          onClick={(event) => {
                            asker.current = event.currentTarget
                            setAsking({ game, kind: 'older' })
                          }}
                          title={t('saves.deleteOlder')}
                          type='button'
                          variant='soft'
                        >
                          <span className='icon-[mdi--broom]' />
                        </IconButton>
                      ) : null}
                      <IconButton
                        aria-label={t('saves.delete')}
                        color='red'
                        onClick={(event) => {
                          asker.current = event.currentTarget
                          setAsking({ game, kind: 'saves' })
                        }}
                        title={t('saves.delete')}
                        type='button'
                        variant='soft'
                      >
                        <span className='icon-[mdi--delete]' />
                      </IconButton>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        ) : null}

        {failed ? (
          <div className='mt-2 text-sm text-(--red-11)' role='alert'>
            {t('saves.deleteFailed')}
          </div>
        ) : null}
      </section>

      <section data-sn-section=''>
        <SettingsTitle className='mb-0'>
          <span className='icon-[mdi--archive]' />
          {t('emulator.backup')}
        </SettingsTitle>
        <SaveBackupSettings onRestored={() => mutate()} />
      </section>

      <GameSnapshots
        game={managing}
        onChanged={() => mutate()}
        onClose={() => setManaging(undefined)}
        onCloseAutoFocus={(event) => {
          if (asker.current?.isConnected) {
            event.preventDefault()
            asker.current.focus()
          }
        }}
      />

      <ConfirmDialog
        description={
          asking && asking.kind !== 'saves'
            ? t('saves.deleteOlderDescription', {
                count: asked.count,
                kept: keptAutoSnapshots,
                size: formatBytes(asked.size, i18n.language),
              })
            : t('saves.deleteDescription')
        }
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (asker.current?.isConnected) {
            asker.current.focus()
          } else {
            keepFocus(() => inList(askedGame.current))
          }
        }}
        onConfirm={confirmed}
        onOpenChange={(open) => {
          if (!open) {
            setAsking(undefined)
          }
        }}
        open={Boolean(asking)}
        title={asking ? question[asking.kind] : ''}
      />
    </div>
  )
}
