import type { LibrarySaveBackupResult } from '#@/api/types.ts'

/** What restoring several files of backups came to, taken together */
export interface RestoredBackups {
  games: number
  gameSaves: number
  /** The files of a backup that weren't among those restored: each backup's, by its number of files */
  missing: { parts: number[]; total: number }[]
  notFound: number
  notFoundGames: LibrarySaveBackupResult['notFoundGames']
  states: number
}

/**
 * Adds up what each restored file came to, and finds the files that were left out: a backup downloaded as several
 * files says in each which of them it is, so restoring files 1 and 3 of 3 shows that 2 is missing
 */
export function combineRestored(results: LibrarySaveBackupResult[]): RestoredBackups {
  const combined: RestoredBackups = { games: 0, gameSaves: 0, missing: [], notFound: 0, notFoundGames: [], states: 0 }
  const backups = new Map<string, { seen: Set<number>; total: number }>()
  for (const result of results) {
    combined.games += result.games
    combined.gameSaves += result.gameSaves
    combined.states += result.states
    combined.notFound += result.notFound
    combined.notFoundGames.push(...result.notFoundGames)
    if (result.part && result.parts && result.parts > 1) {
      // Files without the id they share are told apart by how many there are, which is the best there is
      const key = `${result.backup ?? ''}/${result.parts}`
      const backup = backups.get(key) ?? { seen: new Set<number>(), total: result.parts }
      backup.seen.add(result.part)
      backups.set(key, backup)
    }
  }
  for (const { seen, total } of backups.values()) {
    const parts = Array.from({ length: total }, (_value, index) => index + 1).filter((part) => !seen.has(part))
    if (parts.length > 0) {
      combined.missing.push({ parts, total })
    }
  }
  return combined
}
