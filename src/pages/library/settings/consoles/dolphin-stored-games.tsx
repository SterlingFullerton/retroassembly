import { Button } from '@radix-ui/themes'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { openDolphinStorage, type StoredDolphinGame } from '#@/emulator/dolphin/storage.ts'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { formatBytes } from '#@/utils/client/format-bytes.ts'
import { SettingsTitle } from '../settings-title.tsx'

type Storage = Awaited<ReturnType<typeof openDolphinStorage>>

/**
 * The GameCube and Wii discs the Dolphin player keeps in this browser, so each downloads once: listed when asked for,
 * by a player of their own out of sight, and removed one by one. A disc removed downloads again the next time it's
 * played
 */
export function DolphinStoredGames() {
  const { i18n, t } = useTranslation()
  const { formatSavedAt } = useDate()
  const storage = useRef<Storage | undefined>(undefined)
  const [listed, setListed] = useState<{ games: StoredDolphinGame[]; quota: number; usage: number }>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(
    () => () => {
      storage.current?.close()
      storage.current = undefined
    },
    [],
  )

  async function list() {
    setBusy(true)
    setFailed(false)
    try {
      storage.current ??= await openDolphinStorage()
      setListed(await storage.current.list())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  async function remove(name: string) {
    if (!storage.current) {
      return
    }
    setBusy(true)
    try {
      await storage.current.remove(name)
      setListed(await storage.current.list())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='flex flex-col gap-2' data-testid='dolphin-stored-games'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <SettingsTitle as='h4' className='mb-0 text-base font-normal'>
          {t('dolphin.storedGames')}
        </SettingsTitle>
        {listed ? null : (
          <Button disabled={busy} onClick={list} size='1' variant='soft'>
            {busy ? <span className='icon-[svg-spinners--180-ring] size-4' /> : null}
            {t('dolphin.storedGamesShow')}
          </Button>
        )}
      </div>
      <div className='text-xs text-(--gray-11)'>{t('dolphin.storedGamesNote')}</div>
      {failed ? (
        <p className='text-sm text-(--red-11)' role='alert'>
          {t('dolphin.storedGamesFailed')}
        </p>
      ) : null}
      {listed ? (
        <>
          {listed.games.length === 0 ? (
            <p className='text-sm text-(--gray-11)'>{t('dolphin.storedGamesNone')}</p>
          ) : (
            <ul className='flex flex-col divide-y divide-(--gray-a4)'>
              {listed.games.map((game) => (
                <li className='flex items-center justify-between gap-3 py-1.5' key={game.name}>
                  <span className='flex min-w-0 flex-col'>
                    <span className='truncate text-sm'>{game.title}</span>
                    <span className='text-xs text-(--gray-11)'>
                      {formatBytes(game.size, i18n.language)} · {formatSavedAt(new Date(game.stored).toISOString())}
                    </span>
                  </span>
                  <Button color='red' disabled={busy} onClick={() => remove(game.name)} size='1' variant='soft'>
                    {t('common.delete')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className='text-xs text-(--gray-11)'>
            {t('dolphin.storedGamesUsage', {
              quota: formatBytes(listed.quota, i18n.language),
              used: formatBytes(listed.usage, i18n.language),
            })}
          </p>
        </>
      ) : null}
    </div>
  )
}
