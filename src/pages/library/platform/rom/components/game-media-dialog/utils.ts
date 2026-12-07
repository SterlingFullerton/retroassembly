import { fileOpen } from 'browser-fs-access'

// The pictures a game's media may be, picked or inside a comic book (CBZ): what the server serves as images
const imageExtensions = ['.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp']
const videoExtensions = ['.mp4', '.webm', '.ogv', '.avi', '.mkv', '.mov']

export function selectImageFile() {
  return fileOpen({ extensions: imageExtensions })
}

export function isVideoFile(fileId: string) {
  return videoExtensions.some((ext) => fileId.toLowerCase().endsWith(ext))
}

export function isImageFile(fileId: string) {
  return imageExtensions.some((ext) => fileId.toLowerCase().endsWith(ext))
}

export function isCbzFile(fileId: string) {
  return fileId.toLowerCase().endsWith('.cbz')
}

export function isPdfFile(fileId: string) {
  return fileId.toLowerCase().endsWith('.pdf')
}

export function getFileExtension(fileIdOrUrl: string) {
  const dotIndex = fileIdOrUrl.lastIndexOf('.')
  if (dotIndex === -1) {
    return ''
  }
  return fileIdOrUrl.slice(dotIndex + 1)
}
