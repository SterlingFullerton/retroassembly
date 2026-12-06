import { IconButton } from '@radix-ui/themes'
import { fileOpen } from 'browser-fs-access'
import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWRMutation from 'swr/mutation'
import { client, type InferRequestType, parseResponse } from '#@/api/client.ts'
import { ConfirmDialog } from '#@/pages/library/components/confirm-dialog.tsx'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { useRom } from '#@/pages/library/hooks/use-rom.ts'
import { DialogThumbnail } from './dialog-thumbnail.tsx'

const {
  ':thumbnailId{.+}': { $delete },
  $post,
} = client.roms[':id'].thumbnail
export function GameMediaImages() {
  const { t } = useTranslation()
  const notify = useNotice()
  const rom = useRom()
  const [thumbnailFileIds, setThumbnailFileIds] = useState<string[]>(rom.gameThumbnailFileIds?.split(',') || [])

  const param = { id: rom.id }

  const { isMutating: isUploadingThumbnail, trigger: uploadThumbnail } = useSWRMutation(
    { endpoint: 'roms/:id/thumbnail', method: 'post', param },
    ({ param }, { arg: form }: { arg: InferRequestType<typeof $post>['form'] }) =>
      parseResponse($post({ form, param })),
  )

  const { isMutating: isDeletingThumbnail, trigger: deleteThumbnail } = useSWRMutation(
    { endpoint: 'roms/:id/thumbnail/:thumbnailId', method: 'delete', param },
    (_key, { arg: param }: { arg: InferRequestType<typeof $delete>['param'] }) => parseResponse($delete({ param })),
  )

  const isLoading = isUploadingThumbnail || isDeletingThumbnail

  async function handleClickUploadThumbnail() {
    if (isUploadingThumbnail) {
      return
    }
    const file = await fileOpen()
    if (!file) {
      return
    }
    try {
      const thumbnailIds = await uploadThumbnail({ file })
      setThumbnailFileIds(thumbnailIds?.split(',') || [])
    } catch {
      notify(t('error.uploadFailed'))
    }
  }

  // The picture asked about, while it's being asked
  const [asking, setAsking] = useState<string>()
  async function deleteAsked() {
    const thumbnailId = asking
    if (isDeletingThumbnail || !thumbnailId) {
      return
    }
    try {
      const thumbnailIds = await deleteThumbnail({ id: rom.id, thumbnailId })
      setThumbnailFileIds(thumbnailIds?.split(',') || [])
    } catch {
      notify(t('error.deleteFailed'))
    }
  }

  return (
    <div className={clsx('flex flex-wrap items-center gap-2', { 'pointer-events-none opacity-60': isLoading })}>
      <ConfirmDialog
        onConfirm={deleteAsked}
        onOpenChange={(open) => setAsking(open ? asking : undefined)}
        open={asking !== undefined}
        title={t('game.media.deleteThumbnailConfirm')}
      />
      {thumbnailFileIds.map((thumbnailFileId) => (
        <DialogThumbnail
          deleteLabel={t('common.delete')}
          disabled={isLoading}
          fileId={thumbnailFileId}
          key={thumbnailFileId}
          onDelete={setAsking}
        />
      ))}

      <div className='flex flex-col gap-2'>
        <IconButton
          disabled={isDeletingThumbnail}
          loading={isUploadingThumbnail}
          onClick={handleClickUploadThumbnail}
          title={t('common.upload')}
          type='button'
          variant='soft'
        >
          <span className='icon-[mdi--plus]' />
        </IconButton>
      </div>
    </div>
  )
}
