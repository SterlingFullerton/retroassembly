import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { LibrarySaveBackupResult } from '#@/api/types.ts'
import { combineRestored } from '#@/pages/library/settings/accounts/backup-parts.ts'

function restored(values: Partial<LibrarySaveBackupResult>): LibrarySaveBackupResult {
  return { games: 1, gameSaves: 1, notFound: 0, notFoundGames: [], states: 2, ...values }
}

await describe('combineRestored', async () => {
  await it('adds restored files up', () => {
    const gone = { fileName: 'gone.nes', platform: 'nes', title: 'Gone' }
    const combined = combineRestored([restored({}), restored({ notFound: 1, notFoundGames: [gone] })])
    assert.deepEqual(combined, { games: 2, gameSaves: 2, missing: [], notFound: 1, notFoundGames: [gone], states: 4 })
  })

  await it('finds the files of a backup that were left out', () => {
    function part(number: number, backup = 'a') {
      return restored({ backup, part: number, parts: 3 })
    }
    assert.deepEqual(combineRestored([part(1), part(3)]).missing, [{ parts: [2], total: 3 }])
    assert.deepEqual(combineRestored([part(2), part(1), part(3)]).missing, [])
    // The same file twice is one file
    assert.deepEqual(combineRestored([part(1), part(1)]).missing, [{ parts: [2, 3], total: 3 }])
    // Two backups are told apart
    assert.deepEqual(combineRestored([part(1), part(2), part(3), part(2, 'b')]).missing, [{ parts: [1, 3], total: 3 }])
    // A backup in one file, or of one game, has no others
    assert.deepEqual(combineRestored([restored({}), restored({ part: 1, parts: 1 })]).missing, [])
  })
})
