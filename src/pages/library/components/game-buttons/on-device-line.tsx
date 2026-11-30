import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import {
  describeStoredGame,
  getStoredGamesSnapshot,
  getStoredName,
  type StoredGame,
  subscribeStoredGames,
} from '#@/emulator/game-storage.ts'
import { formatBytes } from '#@/utils/client/format-bytes.ts'

const noDiscs: { fileId: string }[] = []

function getServerSnapshot() {
  return '{}'
}

/**
 * Under Continue and Start on a game's page: whether the game is kept on this device, and its size. For a game on
 * several discs, every disc kept counts, each kept the first time it's played
 */
export function OnDeviceLine({
  discs = noDiscs,
  rom,
}: Readonly<{ discs?: { fileId: string }[]; rom: { fileId: string; fileName: string; platform: string } }>) {
  const { i18n, t } = useTranslation()
  const snapshot = useSyncExternalStore(subscribeStoredGames, getStoredGamesSnapshot, getServerSnapshot)
  const name = getStoredName(rom.fileId)
  let index: Record<string, StoredGame> = {}
  try {
    index = JSON.parse(snapshot) as Record<string, StoredGame>
  } catch {}
  const entry = index[name]
  const names = new Set([name, ...discs.map(({ fileId }) => getStoredName(fileId))])
  const kept = [...names].map((stored) => index[stored]).filter(Boolean)
  if (kept.length === 0) {
    return null
  }
  const size = kept.reduce((sum, game) => sum + game.size, 0)
  // A game stored before its name was kept with it gets it here
  if (entry && !entry.fileName) {
    queueMicrotask(() => describeStoredGame(name, { fileName: rom.fileName, platform: rom.platform }))
  }
  return (
    <div className='mt-3 flex items-center gap-1.5 text-xs'>
      <span className='size-2 rounded-full bg-green-600' />
      {t('storage.onDevice')}
      <span className='text-(--gray-11)'>{formatBytes(size, i18n.language)}</span>
    </div>
  )
}
