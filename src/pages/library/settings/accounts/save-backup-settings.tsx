import { Button, Flex, Switch, Text } from '@radix-ui/themes'
import { fileOpen } from 'browser-fs-access'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWRMutation from 'swr/mutation'
import { client, parseResponse } from '#@/api/client.ts'
import type { LibrarySaveBackupResult } from '#@/api/types.ts'
import { formatBytes } from '#@/utils/client/format-bytes.ts'

/**
 * All the player's saves as one file, in their account's settings: every game's own save with every emulator, its
 * earlier versions, and the snapshots unless they're left out. The file is downloaded, and put back here: on this
 * server or another, for any account. Each game's saves go to the game with the same console and file name. Putting
 * one back replaces nothing: a game save becomes the one in use, above the one that was, and the snapshots the player
 * doesn't have are added
 */
export function SaveBackupSettings() {
  const { i18n, t } = useTranslation()
  const [withSnapshots, setWithSnapshots] = useState(true)
  // What the last download or restore came to, said under the buttons
  const [outcome, setOutcome] = useState<{ failed?: boolean; lines: string[] }>()
  // The files of a backup that's too large for one, each to download
  const [parts, setParts] = useState<{ href: string; size: number }[]>()

  const { isMutating: isChecking, trigger: download } = useSWRMutation('saves_backup/download', async () => {
    setOutcome(undefined)
    const states = withSnapshots ? {} : ({ states: '0' } as const)
    setParts(undefined)
    let files: { games: number; size: number }[]
    try {
      // The download itself can't say there's nothing to back up, or that it's in several files, so that's asked first
      const found = await parseResponse(client.saves_backup.$get({ query: { check: '1', ...states } }))
      files = found.parts
    } catch {
      setOutcome({ lines: [t('emulator.backupNoSaves')] })
      return
    }
    const query = withSnapshots ? '' : '&states=0'
    if (files.length > 1) {
      // A backup too large for one file: each is offered, for the player to download in turn
      setParts(files.map(({ size }, index) => ({ href: `/api/v1/saves_backup?part=${index + 1}${query}`, size })))
      return
    }
    // The server names the file, and sends it as one to keep: the page stays
    location.assign(`/api/v1/saves_backup?part=1${query}`)
  })

  const { isMutating: isRestoring, trigger: restore } = useSWRMutation('saves_backup/restore', async () => {
    let file: File
    try {
      file = await fileOpen({ extensions: ['.zip'] })
    } catch {
      // Closing the file picker without choosing isn't a failure
      return
    }
    setOutcome(undefined)
    let result: LibrarySaveBackupResult
    try {
      result = await parseResponse(client.saves_backup.$post({ form: { file } }))
    } catch (error) {
      setOutcome({ failed: true, lines: [(error as { message?: string })?.message || t('error.backupRestoreFailed')] })
      return
    }
    const lines = [
      result.gameSaves + result.states > 0
        ? t('emulator.backupRestored', { games: result.games, saves: result.gameSaves, states: result.states })
        : t('emulator.backupNothingNew'),
    ]
    if (result.notFound > 0) {
      const names = result.notFoundGames.map(({ fileName, title }) => title || fileName)
      const more = result.notFound - names.length
      lines.push(
        t('emulator.backupNotInLibrary', {
          count: result.notFound,
          names: [...names, ...(more > 0 ? [`+${more}`] : [])].join(', '),
        }),
      )
    }
    setOutcome({ lines })
  })

  return (
    <div className='flex flex-col gap-2 lg:max-w-xl' data-testid='save-backup'>
      <Flex align='center' className='pt-4' gap='2'>
        <span className='icon-[mdi--archive]' />
        <Text size='3' weight='bold'>
          {t('emulator.backup')}
        </Text>
      </Flex>
      <div className='text-xs text-(--gray-11)'>{t('emulator.backupNote')}</div>
      <label className='flex items-center justify-between gap-2 text-sm'>
        {t('emulator.backupSnapshots')}
        <Switch
          checked={withSnapshots}
          onCheckedChange={(checked) => {
            setWithSnapshots(checked)
            setParts(undefined)
          }}
        />
      </label>
      <div className='flex flex-wrap gap-2'>
        <Button
          className='max-sm:flex-auto!'
          loading={isChecking}
          onClick={() => download()}
          type='button'
          variant='soft'
        >
          <span className='icon-[mdi--archive-arrow-down]' />
          {t('emulator.downloadBackup')}
        </Button>
        <Button
          className='max-sm:flex-auto!'
          loading={isRestoring}
          onClick={() => restore()}
          type='button'
          variant='soft'
        >
          <span className='icon-[mdi--archive-arrow-up]' />
          {t('emulator.restoreBackup')}
        </Button>
      </div>
      {parts ? (
        <div className='flex flex-col gap-2' data-testid='save-backup-parts'>
          <div className='text-xs text-(--gray-11)'>{t('emulator.backupParts', { count: parts.length })}</div>
          <div className='flex flex-wrap gap-2'>
            {parts.map(({ href, size }, index) => (
              <Button asChild key={href} size='1' variant='soft'>
                <a download href={href}>
                  <span className='icon-[mdi--archive-arrow-down]' />
                  {t('emulator.backupPart', { part: index + 1 })}
                  <span className='opacity-70'>{formatBytes(size, i18n.language)}</span>
                </a>
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {outcome ? (
        <output className={`text-xs ${outcome.failed ? 'text-(--red-11)' : 'text-(--gray-11)'}`}>
          {outcome.lines.map((line) => (
            <span className='block' key={line}>
              {line}
            </span>
          ))}
        </output>
      ) : null}
    </div>
  )
}
