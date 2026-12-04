// A snapshot's picture is only ever shown small, in the list of saves, but RetroArch takes it at the size the game is
// drawn: full-screen, through a CRT shader, that's a busy picture of many megabytes, past what the server takes for one.
// So it's made smaller before it's sent

/** How wide or tall a snapshot's picture is at most: room for the list of saves on a sharp screen */
export const thumbnailSide = 640

/** Its size scaled to fit within `side` on its longer edge, never larger than it was */
export function fitWithin({ height, width }: { height: number; width: number }, side = thumbnailSide) {
  const scale = Math.min(1, side / Math.max(width, height, 1))
  return { height: Math.max(1, Math.round(height * scale)), width: Math.max(1, Math.round(width * scale)) }
}

/** `picture` made no larger than thumbnailSide on its longer edge, as a PNG; as it was when it's small already or can't be read */
export async function shrinkThumbnail(picture: Blob) {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
    return picture
  }
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(picture)
    const { height, width } = fitWithin(bitmap)
    if (width === bitmap.width && height === bitmap.height) {
      return picture
    }
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) {
      return picture
    }
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)
    return await canvas.convertToBlob({ type: 'image/png' })
  } catch {
    return picture
  } finally {
    bitmap?.close()
  }
}
