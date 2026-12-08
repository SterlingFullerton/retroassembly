import { Button, Dialog, IconButton } from '@radix-ui/themes'
import { fileOpen } from 'browser-fs-access'
import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLoaderData } from 'react-router'
import useSWR from 'swr'
import useSWRMutation from 'swr/mutation'
import { client, parseResponse } from '#@/api/client.ts'
import { resolveConsole } from '#@/consoles/registry.ts'
import { getSoloSaveKind } from '#@/emulator/linked-ds/kinds.ts'
import { DialogRoot } from '#@/pages/library/components/dialog-root.tsx'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { useLibraryRefresh } from '#@/pages/library/hooks/use-library-refresh.ts'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import type { clientLoader as loader } from '#@/pages/routes/library-platform-rom.tsx'
import { getRomGoodcodes } from '#@/utils/client/library.ts'
import { aimAtSnapshots } from './snapshots.tsx'
import { useAgo } from './use-ago.ts'

// Files a save from another emulator may come as: RetroArch's .srm, the common .sav, and DeSmuME's .dsv; or, for an
// emulator that keeps its saves in a folder (PPSSPP's SAVEDATA), that folder as a zip
const uploadExtensions = ['.srm', '.sav', '.dsv']
const folderUploadExtensions = ['.zip']

type Rom = Awaited<ReturnType<typeof loader>>['rom']

/** Picks a save file from another emulator and keeps it as the game's save; `done` runs once it's kept */
function useGameSaveUpload(rom: Rom, done: () => Promise<unknown>) {
  const { t } = useTranslation()
  const notify = useNotice()
  const { preference } = usePreference()
  const chosenCore = preference.emulator.platform[rom.platform]?.core ?? ''
  const { saveFileType: ownType, saveFolder } = resolveConsole(rom.platform, chosenCore)
  // melonDS DS keeps its save as melonDS's (see getSoloSaveKind)
  const shared = getSoloSaveKind(chosenCore)
  const core = shared?.core ?? chosenCore
  const saveFileType = shared?.type ?? ownType

  return useSWRMutation('game_saves/upload', async () => {
    const file = await fileOpen({ extensions: saveFolder ? folderUploadExtensions : uploadExtensions })
    if (!file.size) {
      return
    }
    try {
      await client.game_saves.$post({ form: { core, file, fileType: saveFileType, rom: rom.id } })
    } catch {
      notify(t('error.failedToUploadSave'))
      return
    }
    await done()
  })
}

/**
 * The game's own save (memory card, battery save) on its page: when it was last kept, with buttons to download it,
 * upload one from another emulator, and see its earlier versions. A change takes effect the next time the game starts
 */
export function InGameSave() {
  const { t } = useTranslation()
  const { gameSave, rom } = useLoaderData<typeof loader>()
  const [open, setOpen] = useState(false)
  const refresh = useLibraryRefresh()
  const ago = useAgo()
  const { isMutating: isUploading, trigger: upload } = useGameSaveUpload(rom, refresh)
  const name = getRomGoodcodes(rom).rom

  return (
    <div
      className='mt-4 flex items-center gap-2 border-t border-(--gray-5) pt-3'
      data-sn-section=''
      // Up from these buttons goes to the snapshot above, not past the row
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement) {
          aimAtSnapshots(event.target, 'up')
        }
      }}
    >
      <h2 className='text-base font-semibold'>{t('emulator.inGameSave')}</h2>
      <span className='mr-auto text-(--gray-11)' suppressHydrationWarning>
        {/* With none, the line is just its name and the upload button */}
        {gameSave ? ago(gameSave.createdAt) : null}
      </span>
      {gameSave ? (
        <IconButton asChild variant='soft'>
          <a
            aria-label={t('common.download')}
            title={t('common.download')}
            download={`${name}.${gameSave.fileId.split('.').pop()}`}
            href={getFileUrl(gameSave.fileId)}
          >
            <span className='icon-[mdi--download] size-5' />
          </a>
        </IconButton>
      ) : null}
      <IconButton
        aria-label={t('common.upload')}
        loading={isUploading}
        onClick={() => upload()}
        title={t('common.upload')}
        variant='soft'
      >
        <span className='icon-[mdi--upload] size-5' />
      </IconButton>
      {gameSave ? (
        <DialogRoot onOpenChange={setOpen} open={open}>
          <Dialog.Trigger>
            <IconButton aria-label={t('emulator.earlierVersions')} title={t('emulator.earlierVersions')} variant='soft'>
              <span className='icon-[mdi--history] size-5' />
            </IconButton>
          </Dialog.Trigger>
          {open ? <InGameSaveDialog rom={rom} /> : null}
        </DialogRoot>
      ) : null}
    </div>
  )
}

function InGameSaveDialog({ rom }: Readonly<{ rom: Rom }>) {
  const { t } = useTranslation()
  const { preference } = usePreference()
  const refresh = useLibraryRefresh()
  const notify = useNotice()
  const ago = useAgo()
  const chosenCore = preference.emulator.platform[rom.platform]?.core ?? ''
  const core = getSoloSaveKind(chosenCore)?.core ?? chosenCore
  const { formatSavedAt } = useDate()
  const name = getRomGoodcodes(rom).rom

  const {
    data: versions = [],
    isLoading,
    mutate,
  } = useSWR({ core, endpoint: 'game_saves', rom: rom.id }, () =>
    parseResponse(client.game_saves.$get({ query: { core, rom: rom.id } })),
  )

  async function changed() {
    await mutate()
    // The game's page learns of the new save, so the next Start puts it in place
    await refresh()
  }

  const { isMutating: isRestoring, trigger: restore } = useSWRMutation(
    'game_saves/restore',
    async (_key, { arg: id }: { arg: string }) => {
      try {
        await client.game_saves[':id'].restore.$post({ param: { id } })
      } catch {
        notify(t('error.restoreFailed'))
        return
      }
      await changed()
    },
  )

  const { isMutating: isUploading, trigger: upload } = useGameSaveUpload(rom, changed)

  return (
    <Dialog.Content aria-describedby={undefined} maxWidth='480px'>
      <Dialog.Title>{t('emulator.inGameSave')}</Dialog.Title>

      {versions.length > 0 ? (
        <ul className='flex flex-col'>
          {versions.map((version, index) => (
            <li
              className='group flex h-12 items-center gap-3 border-t border-(--gray-4) px-1.5 text-sm'
              key={version.id}
            >
              <span className='flex-1'>
                {formatSavedAt(version.createdAt)}
                <span className='ml-2 text-xs text-(--gray-10)'>{ago(version.createdAt)}</span>
              </span>
              {index === 0 ? (
                <span className='text-xs font-semibold text-(--accent-11)'>{t('emulator.inUse')}</span>
              ) : null}
              <span
                className={clsx(
                  'flex gap-1 transition-opacity',
                  '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100',
                )}
              >
                <IconButton asChild radius='full' variant='ghost'>
                  <a
                    aria-label={t('common.download')}
                    download={`${name}.${version.fileId.split('.').pop()}`}
                    href={getFileUrl(version.fileId)}
                    title={t('common.download')}
                  >
                    <span className='icon-[mdi--download] size-4' />
                  </a>
                </IconButton>
                {index === 0 ? null : (
                  <IconButton
                    aria-label={t('emulator.restore')}
                    disabled={isRestoring}
                    onClick={() => restore(version.id)}
                    radius='full'
                    title={t('emulator.restore')}
                    variant='ghost'
                  >
                    <span className='icon-[mdi--backup-restore] size-4' />
                  </IconButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className='border-t border-(--gray-4) py-6 text-center text-sm text-(--gray-10)'>
          {isLoading ? <span className='icon-[svg-spinners--180-ring]' /> : t('emulator.noInGameSave')}
        </div>
      )}

      <div className='mt-4 flex justify-between'>
        <Button loading={isUploading} onClick={() => upload()} variant='soft'>
          <span className='icon-[mdi--upload]' />
          {t('common.upload')}
        </Button>
        <Dialog.Close>
          <Button variant='soft'>{t('common.close')}</Button>
        </Dialog.Close>
      </div>
    </Dialog.Content>
  )
}
