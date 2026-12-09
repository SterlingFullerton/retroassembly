import { DropdownMenu } from '@radix-ui/themes'
import { fileOpen } from 'browser-fs-access'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useRevalidator } from 'react-router'
import { client } from '#@/api/client.ts'
import { UserAvatar } from '#@/pages/library/components/user-avatar.tsx'

// Stored as a square this many pixels across: sharp at the largest it's shown, on a screen of twice the density
const side = 256

/** A picked picture as the square, centered, shrunk to `side`, that's stored: WebP, or PNG where a browser can't make it */
async function squarePicture(file: Blob) {
  const bitmap = await createImageBitmap(file)
  const crop = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('No canvas')
  }
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, side, side)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/webp', 0.85)
  })
  if (!blob) {
    throw new Error('No picture')
  }
  const extension = blob.type === 'image/webp' ? 'webp' : 'png'
  return new File([blob], `avatar.${extension}`, { type: blob.type })
}

/**
 * The signed-in user's picture on their profile, which opens a menu to add, change or remove it. Each is kept at once,
 * and the page's data is loaded again so the picture shows everywhere
 */
export function ProfilePicture({ fileId, name }: Readonly<{ fileId?: null | string; name: string }>) {
  const { t } = useTranslation()
  const { revalidate } = useRevalidator()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function change(save: () => Promise<unknown>) {
    setBusy(true)
    setFailed(false)
    try {
      await save()
      await revalidate()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  async function handleUpload() {
    let picked: File
    try {
      picked = await fileOpen({ extensions: ['.gif', '.jpeg', '.jpg', '.png', '.webp'], mimeTypes: ['image/*'] })
    } catch {
      // Picking was cancelled
      return
    }
    await change(async () => client.users.current.avatar.$post({ form: { file: await squarePicture(picked) } }))
  }

  async function handleRemove() {
    await change(() => client.users.current.avatar.$delete())
  }

  return (
    // `contents`: the note below joins the page header as its own full-width line, so it never pushes the name aside
    <div className='contents'>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger disabled={busy}>
          <button
            aria-label={fileId ? t('profile.changePicture') : t('profile.addPicture')}
            className='group relative rounded-full'
            data-sn-enabled=''
            data-testid='profile-picture'
            type='button'
          >
            <UserAvatar
              className='size-14 bg-(--accent-9) text-xl text-white sm:size-16 sm:text-2xl'
              fileId={fileId}
              name={name}
            />
            {/* A camera on the circle's edge says it can be changed */}
            <span className='absolute -right-1 -bottom-1 grid size-6 place-items-center rounded-full border-2 border-(--color-background) bg-(--gray-3) text-(--gray-12) group-hover:bg-(--gray-5)'>
              <span className={busy ? 'icon-[svg-spinners--180-ring] size-3.5' : 'icon-[mdi--camera] size-3.5'} />
            </span>
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align='start'>
          <DropdownMenu.Item onSelect={handleUpload}>
            <span className='icon-[mdi--upload]' />
            {fileId ? t('profile.changePicture') : t('profile.addPicture')}
          </DropdownMenu.Item>
          {fileId ? (
            <DropdownMenu.Item color='red' onSelect={handleRemove}>
              <span className='icon-[mdi--delete]' />
              {t('profile.removePicture')}
            </DropdownMenu.Item>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      {failed ? (
        <span className='order-last w-full text-sm text-(--red-11)' role='alert'>
          {t('profile.pictureFailed')}
        </span>
      ) : null}
    </div>
  )
}
