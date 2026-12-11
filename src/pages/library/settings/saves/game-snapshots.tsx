import { Dialog, IconButton } from '@radix-ui/themes'
import { DateTime } from 'luxon'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import type { SavedGame } from '#@/api/types.ts'
import { ConfirmDialog } from '#@/pages/library/components/confirm-dialog.tsx'
import { DialogCloseButton } from '#@/pages/library/components/dialog-close-button.tsx'
import { DialogRoot } from '#@/pages/library/components/dialog-root.tsx'
import { useAgo } from '#@/pages/library/platform/rom/components/use-ago.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { keepFocus } from './keep-focus.ts'
import { nameOf } from './saved-game-name.ts'

interface GameSnapshotsProps {
  /** The game whose snapshots are shown: none closes the dialog */
  game?: SavedGame
  /** A snapshot was deleted: what lists the saves is asked again */
  onChanged: () => unknown
  onClose: () => void
  /** Where the focus goes once it's closed: prevent the default to place it */
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * A game's snapshots, taken by hand and automatic, newest first, each to download or delete: what the game's own page
 * offers, here for every game the player has saves of, one that left the library among them
 */
export function GameSnapshots({ game, onChanged, onClose, onCloseAutoFocus }: Readonly<GameSnapshotsProps>) {
  const { t } = useTranslation()
  const ago = useAgo()
  const { data: snapshots, mutate } = useSWR(
    game ? { endpoint: 'saves/snapshots', method: 'get', rom: game.id } : null,
    ({ rom }) => parseResponse(client.saves[':rom'].snapshots.$get({ param: { rom } })),
  )
  const [asking, setAsking] = useState<string>()
  const [failed, setFailed] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  // The button that asked to delete: the focus goes back to it when the question is backed out of
  const asker = useRef<HTMLButtonElement>(null)
  const askedAt = useRef(0)
  const name = game ? nameOf(game) : ''

  async function remove(id: string) {
    setFailed(false)
    try {
      await parseResponse(client.states[':id'].$delete({ param: { id } }))
    } catch {
      setFailed(true)
    }
    await mutate()
    await onChanged()
    keepFocus(afterDelete)
  }

  // Where the deleted snapshot was, the next one takes the focus; after the last one, the one before it
  function afterDelete() {
    const left = [...(list.current?.children ?? [])]
    const next = left[Math.min(askedAt.current, left.length - 1)]
    return (
      next?.querySelector<HTMLElement>('button') ??
      list.current?.closest('[role=dialog]')?.querySelector<HTMLElement>('button')
    )
  }

  return (
    <DialogRoot
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      open={Boolean(game)}
    >
      <Dialog.Content aria-describedby={undefined} maxWidth='720px' onCloseAutoFocus={onCloseAutoFocus}>
        <Dialog.Title>
          {t('saves.snapshotsOf', { game: name })}{' '}
          {snapshots ? <span className='font-normal text-(--gray-11)'>{snapshots.length}</span> : null}
        </Dialog.Title>
        {snapshots?.length === 0 ? <p className='text-sm text-(--gray-11)'>{t('saves.noSnapshotsLeft')}</p> : null}
        {failed ? (
          <div className='mb-2 text-sm text-(--red-11)' role='alert'>
            {t('error.deleteFailed')}
          </div>
        ) : null}
        <ul className='grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4' data-testid='saves-snapshots' ref={list}>
          {snapshots?.map((snapshot) => {
            const taken = DateTime.fromJSDate(new Date(snapshot.createdAt))
            return (
              <li className='text-xs text-(--gray-11)' key={snapshot.id}>
                <img
                  alt=''
                  className='mb-1 block aspect-4/3 w-full rounded-lg bg-black object-contain'
                  loading='lazy'
                  src={getFileUrl(snapshot.thumbnailFileId)}
                />
                <div className='flex items-center justify-between gap-2'>
                  <div className='min-w-0'>
                    <div className='truncate' title={taken.toLocaleString(DateTime.DATETIME_MED)}>
                      {ago(snapshot.createdAt)}
                    </div>
                    {snapshot.type === 'auto' ? <div>{t('saves.automatic')}</div> : null}
                  </div>
                  <div className='flex shrink-0 gap-1'>
                    <IconButton asChild size='1' variant='soft'>
                      <a
                        aria-label={t('common.download')}
                        data-sn-enabled=''
                        download={`${name} ${taken.toFormat('yyyy-MM-dd HH-mm')}.state`}
                        href={getFileUrl(snapshot.fileId)}
                        title={t('common.download')}
                      >
                        <span className='icon-[mdi--download] size-4' />
                      </a>
                    </IconButton>
                    <IconButton
                      aria-label={t('common.delete')}
                      color='red'
                      onClick={(event) => {
                        asker.current = event.currentTarget
                        askedAt.current = Math.max(0, snapshots.indexOf(snapshot))
                        setAsking(snapshot.id)
                      }}
                      size='1'
                      title={t('common.delete')}
                      type='button'
                      variant='soft'
                    >
                      <span className='icon-[mdi--delete] size-4' />
                    </IconButton>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        <ConfirmDialog
          description={t('dialog.cannotBeBroughtBack')}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (asker.current?.isConnected) {
              asker.current.focus()
            } else {
              keepFocus(afterDelete)
            }
          }}
          onConfirm={() => (asking ? remove(asking) : undefined)}
          onOpenChange={(open) => {
            if (!open) {
              setAsking(undefined)
            }
          }}
          open={Boolean(asking)}
          title={t('dialog.deleteSnapshot')}
        />
        <DialogCloseButton />
      </Dialog.Content>
    </DialogRoot>
  )
}
