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
import {
  convertDownloadedSave,
  convertsDownloadedSave,
  convertUploadedSave,
  getDownloadExtension,
  getUploadExtensions,
} from '#@/emulator/save-formats.ts'
import { DialogCloseButton } from '#@/pages/library/components/dialog-close-button.tsx'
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

// An emulator that keeps its saves in a folder (PPSSPP's SAVEDATA) is given that folder as a zip; any other, a save
// file from another emulator (see emulator/save-formats.ts)
const folderUploadExtensions = ['.zip']

type Rom = Awaited<ReturnType<typeof loader>>['rom']

/** The game's save as it is now, or none */
async function fetchCurrentSave(core: string, rom: string) {
  const [latest] = await parseResponse(client.game_saves.$get({ query: { core, rom } }))
  if (!latest) {
    return
  }
  const response = await fetch(getFileUrl(latest.fileId))
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined
}

/** A picked save file as the game's emulator reads it, or none when it isn't a save the emulator can use */
async function readSaveFile(file: File, game: { core: string; platform: string; rom: string }) {
  // A Nintendo 64 file is one part of the emulator's save, put into the save the game has
  const current = game.platform === 'n64' ? await fetchCurrentSave(game.core, game.rom) : undefined
  const save = convertUploadedSave(new Uint8Array(await file.arrayBuffer()), { ...game, current, fileName: file.name })
  return save ? new File([save], file.name) : undefined
}

/**
 * Downloads a save named `name`, kept as `fileId` for emulator `core`: as other emulators read it, when it's kept
 * otherwise (see convertDownloadedSave)
 */
async function downloadSave({
  core,
  fileId,
  name,
  platform,
}: {
  core: string
  fileId: string
  name: string
  platform: string
}) {
  const response = await fetch(getFileUrl(fileId))
  const kept = new Uint8Array(await response.arrayBuffer())
  const converted = convertDownloadedSave(kept, { core, platform })
  const extension = converted?.extension ?? getDownloadExtension(platform, fileId.split('.').pop() ?? '')
  const url = URL.createObjectURL(new Blob([converted?.content ?? kept]))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.${extension}`
  link.click()
  URL.revokeObjectURL(url)
}

/** A save's download link, which changes the file on the way for a save other emulators read otherwise */
function SaveDownloadLink({
  children,
  core,
  fileId,
  name,
  platform,
  ...props
}: Readonly<
  { core: string; fileId: string; name: string; platform: string } & Omit<
    React.ComponentProps<'a'>,
    'download' | 'href' | 'onClick'
  >
>) {
  const converts = convertsDownloadedSave({ core, platform })
  return (
    <a
      {...props}
      download={`${name}.${getDownloadExtension(platform, fileId.split('.').pop() ?? '')}`}
      href={getFileUrl(fileId)}
      onClick={
        converts
          ? async (event) => {
              event.preventDefault()
              try {
                await downloadSave({ core, fileId, name, platform })
              } catch {
                // Should the save not be read, the file is downloaded as it's kept
                globalThis.location.assign(getFileUrl(fileId))
              }
            }
          : undefined
      }
    >
      {children}
    </a>
  )
}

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

  const extensions = saveFolder ? folderUploadExtensions : getUploadExtensions(rom.platform)
  // The kinds of file taken, as a player reads them: said beside the button, and when a file is turned away
  const accepted = extensions.join(', ')

  const mutation = useSWRMutation('game_saves/upload', async () => {
    const picked = await fileOpen({ extensions })
    const file = saveFolder ? picked : await readSaveFile(picked, { core, platform: rom.platform, rom: rom.id })
    if (!file?.size) {
      notify(t('error.saveNotRecognized', { types: accepted }))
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
  return { ...mutation, accepted, core }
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
  const { accepted, core, isMutating: isUploading, trigger: upload } = useGameSaveUpload(rom, refresh)
  const name = getRomGoodcodes(rom).rom

  return (
    <div
      className='mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-(--gray-5) pt-3'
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
          <SaveDownloadLink
            aria-label={t('common.download')}
            core={core}
            fileId={gameSave.fileId}
            name={name}
            platform={rom.platform}
            title={t('common.download')}
          >
            <span className='icon-[mdi--download] size-5' />
          </SaveDownloadLink>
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
      {/* On its own line under the row: the kinds of file the upload takes */}
      <p className='w-full text-xs text-(--gray-10)' data-testid='save-accepts'>
        {t('emulator.inGameSaveAccepts', { types: accepted })}
      </p>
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

  const { accepted, isMutating: isUploading, trigger: upload } = useGameSaveUpload(rom, changed)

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
                  <SaveDownloadLink
                    aria-label={t('common.download')}
                    core={core}
                    fileId={version.fileId}
                    name={name}
                    platform={rom.platform}
                    title={t('common.download')}
                  >
                    <span className='icon-[mdi--download] size-4' />
                  </SaveDownloadLink>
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

      <div className='mt-4 flex flex-wrap items-center gap-x-3 gap-y-1'>
        <Button loading={isUploading} onClick={() => upload()} variant='soft'>
          <span className='icon-[mdi--upload]' />
          {t('common.upload')}
        </Button>
        <p className='text-xs text-(--gray-10)'>{t('emulator.inGameSaveAccepts', { types: accepted })}</p>
      </div>

      <DialogCloseButton />
    </Dialog.Content>
  )
}
