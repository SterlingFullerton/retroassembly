import { Button } from '@radix-ui/themes'
import { attemptAsync } from 'es-toolkit'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useRevalidator } from 'react-router'
import useSWR from 'swr'
import { client, parseResponse } from '#@/api/client.ts'
import type { LibraryScanItem, LibraryScanReport } from '#@/api/types.ts'
import { usePermissions } from '#@/pages/library/hooks/use-permissions.ts'
import { SettingsTitle } from '../settings-title.tsx'

/** How often a running scan is checked on */
const pollInterval = 2000

/** A few of a scan's files, by their path in the folder */
function ScanFiles({ count, items, label }: Readonly<{ count: number; items: LibraryScanItem[]; label: string }>) {
  if (!count) {
    return null
  }
  return (
    <details className='text-xs'>
      <summary className='cursor-pointer text-(--gray-11)'>{label}</summary>
      <ul className='mt-1 max-h-40 overflow-y-auto pl-4 text-(--gray-11)'>
        {items.map((item) => (
          <li className='[overflow-wrap:anywhere]' key={item.path}>
            {item.path}
          </li>
        ))}
        {count > items.length ? <li>…</li> : null}
      </ul>
    </details>
  )
}

/** What the last scan did: the games and BIOS files it added, and the files it passed over or found missing */
function ScanReport({ report }: Readonly<{ report: LibraryScanReport }>) {
  const { t } = useTranslation()
  if (report.error) {
    return <div className='mt-3 text-sm text-(--red-11)'>{report.error}</div>
  }
  return (
    <div className='mt-3 flex flex-col gap-1 text-sm'>
      <div>{t('libraryScan.added', { count: report.addedCount })}</div>
      {report.biosCount ? <div>{t('libraryScan.bioses', { count: report.biosCount })}</div> : null}
      <ScanFiles count={report.addedCount} items={report.added} label={t('libraryScan.showAdded')} />
      <ScanFiles
        count={report.skippedCount}
        items={report.skipped}
        label={t('libraryScan.skipped', { count: report.skippedCount })}
      />
      <div className='text-(--red-11)'>
        <ScanFiles
          count={report.missingCount}
          items={report.missing}
          label={t('libraryScan.missing', { count: report.missingCount })}
        />
      </div>
    </div>
  )
}

/**
 * The games folder on the server (LIBRARY_DIR), for an admin: scanning it adds the games and BIOS files in it that the
 * library doesn't have, where they are. Shown only when the server has one
 */
export function GamesFolderScan() {
  const { t } = useTranslation()
  const { isAdmin } = usePermissions()
  const { revalidate } = useRevalidator()
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState(false)
  const wasRunning = useRef(false)
  const { data, mutate } = useSWR(isAdmin ? 'library/scan' : null, () => parseResponse(client.library.scan.$get()), {
    async onSuccess(status) {
      // Just finished: the games it added are shown
      const finished = wasRunning.current && !status.running
      wasRunning.current = status.running
      if (finished && status.last?.addedCount) {
        await revalidate()
      }
    },
    refreshInterval: (status) => (status?.running ? pollInterval : 0),
  })

  if (!data?.folder) {
    return null
  }

  async function scan() {
    setStarting(true)
    setFailed(false)
    const [error] = await attemptAsync(() => parseResponse(client.library.scan.$post()))
    setStarting(false)
    setFailed(Boolean(error))
    await mutate()
  }

  const { last, running } = data
  return (
    <div className='mb-6 border-b border-(--gray-a4) pb-6' data-sn-section=''>
      <div className='flex items-center justify-between gap-3'>
        <div className='min-w-0'>
          <SettingsTitle className='mb-0'>{t('libraryScan.title')}</SettingsTitle>
          <div className='text-xs text-(--gray-11)'>{t('libraryScan.note')}</div>
        </div>
        <Button disabled={running || starting} loading={running || starting} onClick={scan} type='button'>
          <span className='icon-[mdi--folder-search-outline]' />
          {t('libraryScan.scan')}
        </Button>
      </div>
      {failed ? <div className='mt-3 text-sm text-(--red-11)'>{t('libraryScan.failed')}</div> : null}
      {running ? <div className='mt-3 text-sm text-(--gray-11)'>{t('libraryScan.running')}</div> : null}
      {!running && last ? <ScanReport report={last} /> : null}
    </div>
  )
}
