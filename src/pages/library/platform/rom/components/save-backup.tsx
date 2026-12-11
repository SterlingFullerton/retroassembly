import { IconButton } from '@radix-ui/themes'
import { fileOpen } from 'browser-fs-access'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLoaderData } from 'react-router'
import useSWRMutation from 'swr/mutation'
import { client, parseResponse } from '#@/api/client.ts'
import { ConfirmDialog } from '#@/pages/library/components/confirm-dialog.tsx'
import { useLibraryRefresh } from '#@/pages/library/hooks/use-library-refresh.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import type { clientLoader as loader } from '#@/pages/routes/library-platform-rom.tsx'

/**
 * The player's saves of the game as one file, on its page: the game's own save with every emulator, its earlier
 * versions, and the snapshots. The file is downloaded, and put back here: on this server or another, for any account.
 * Putting one back replaces nothing: its game save becomes the one in use, above the one that was, and the snapshots
 * the player doesn't have are added
 */
export function SaveBackup() {
  const { t } = useTranslation()
  const { gameSave, rom, states } = useLoaderData<typeof loader>()
  const refresh = useLibraryRefresh()
  const notify = useNotice()
  // A backup made from a game with another file name, waiting for the player to say it's this game's
  const [asking, setAsking] = useState<{ file: File; name: string }>()

  const { isMutating: isRestoring, trigger: restore } = useSWRMutation(
    'saves_backup/restore',
    async (_key, { arg: confirmed }: { arg?: File }) => {
      try {
        const file = confirmed ?? (await fileOpen({ extensions: ['.zip'] }))
        const result = await parseResponse(
          client.roms[':id'].saves_backup.$post({
            form: { file, ...(confirmed ? { confirm: 'true' } : {}) },
            param: { id: rom.id },
          }),
        )
        if (result.otherGame) {
          setAsking({ file, name: result.otherGame.title || result.otherGame.fileName })
          return
        }
        const restored = result.gameSaves + result.states > 0
        notify(
          restored
            ? t('emulator.backupRestored', { saves: result.gameSaves, states: result.states })
            : t('emulator.backupNothingNew'),
          { tone: 'info' },
        )
        if (restored) {
          await refresh()
        }
      } catch (error) {
        // Closing the file picker without choosing isn't a failure
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          notify(t('error.backupRestoreFailed'))
        }
      }
    },
  )

  return (
    <div
      className='mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-(--gray-5) pt-3'
      data-sn-section=''
    >
      <ConfirmDialog
        confirm={{ icon: 'icon-[mdi--archive-arrow-up]', label: t('emulator.restore') }}
        description={t('dialog.restoreOtherGameBackupDescription', { name: asking?.name })}
        onConfirm={() => restore(asking?.file)}
        onOpenChange={(open) => (open ? undefined : setAsking(undefined))}
        open={Boolean(asking)}
        title={t('dialog.restoreOtherGameBackup')}
      />
      <h2 className='mr-auto text-base font-semibold'>{t('emulator.backup')}</h2>
      {gameSave || states.length > 0 ? (
        <IconButton asChild variant='soft'>
          {/* The server names the file */}
          <a
            aria-label={t('emulator.downloadBackup')}
            download
            href={`/api/v1/roms/${encodeURIComponent(rom.id)}/saves_backup`}
            title={t('emulator.downloadBackup')}
          >
            <span className='icon-[mdi--archive-arrow-down] size-5' />
          </a>
        </IconButton>
      ) : null}
      <IconButton
        aria-label={t('emulator.restoreBackup')}
        loading={isRestoring}
        onClick={() => restore(undefined)}
        title={t('emulator.restoreBackup')}
        variant='soft'
      >
        <span className='icon-[mdi--archive-arrow-up] size-5' />
      </IconButton>
      {/* On its own line under the row, as the game save's is, so it's read whole on a phone */}
      <p className='w-full text-xs text-(--gray-10)'>{t('emulator.backupNote')}</p>
    </div>
  )
}
