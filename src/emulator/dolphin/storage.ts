import { DolphinPlayer, type DolphinStoredGame } from './dolphin-embed.js'
import { createDolphinFrame, parseDolphinGameName } from './launch.ts'

// The discs the Dolphin player keeps in this browser's storage (its origin's private file system, OPFS), so a game
// downloads once: listed and removed through a player of their own, out of sight, as no game runs on the page that
// shows them

export interface StoredDolphinGame {
  /** The file's id, from the name it's kept under, when the app named it */
  fileId?: string
  name: string
  size: number
  /** When it was stored, in ms */
  stored: number
  title: string
}

/** The stored games as the app shows them: by title, the most recently stored first among equals */
export function describeStoredGames(games: readonly DolphinStoredGame[]): StoredDolphinGame[] {
  return games
    .map(({ name, size, stored }) => {
      const parsed = parseDolphinGameName(name)
      return { fileId: parsed?.fileId, name, size, stored, title: parsed?.title ?? name }
    })
    .toSorted((a, b) => a.title.localeCompare(b.title) || b.stored - a.stored)
}

/** A player loaded out of sight to reach its storage; close() takes it away */
export async function openDolphinStorage() {
  const frame = createDolphinFrame(document)
  const player = new DolphinPlayer(frame)
  function close() {
    player.dispose()
    frame.remove()
  }
  try {
    await player.ready()
  } catch (error) {
    close()
    throw error
  }
  return {
    close,
    async list() {
      const { games, quota, usage } = await player.listGames()
      return { games: describeStoredGames(games), quota, usage }
    },
    remove: (name: string) => player.removeGame(name),
  }
}
