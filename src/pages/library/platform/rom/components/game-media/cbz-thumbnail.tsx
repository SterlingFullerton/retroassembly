import { BlobReader, BlobWriter, HttpRangeReader, ZipReader } from '@zip.js/zip.js'
import { useTranslation } from 'react-i18next'
import useSWRImmutable from 'swr/immutable'
import { fetchBlob } from '#@/utils/client/fetch-file.ts'
import { isImageFile } from '../game-media-dialog/utils.ts'

interface CbzCoverProps {
  src: string
}

export function CbzCover({ src }: Readonly<CbzCoverProps>) {
  const { t } = useTranslation()
  const {
    data: coverUrl,
    error,
    isLoading,
  } = useSWRImmutable(src, async (src) => {
    // Only the comic's index and first page are read, a part at a time, not the whole file. A server that can't send
    // parts of a file sends it whole
    let entries
    try {
      entries = await new ZipReader(new HttpRangeReader(src)).getEntries()
    } catch {
      entries = await new ZipReader(new BlobReader(await fetchBlob(src))).getEntries()
    }
    const firstImage = entries
      .filter((entry) => !entry.directory)
      .filter((entry) => {
        const name = entry.filename.toLowerCase()
        return isImageFile(name)
      })
      .toSorted((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }))
      .at(0)

    if (firstImage) {
      const data = await firstImage.getData?.(new BlobWriter())
      if (data) {
        return URL.createObjectURL(data)
      }
    }
  })

  if (isLoading) {
    return (
      <div className='flex size-full items-center justify-center'>
        <span className='icon-[svg-spinners--180-ring] size-5 animate-spin text-neutral-400' />
      </div>
    )
  }

  if (error || !coverUrl) {
    return (
      <div className='flex size-full items-center justify-center'>
        <span className='icon-[mdi--book-open-page-variant] size-5 text-neutral-500' />
      </div>
    )
  }

  return <img alt={t('game.media.cover')} className='size-full object-cover' src={coverUrl} />
}
