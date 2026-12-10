import { IconButton } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { useLoaderData } from 'react-router'
import type { clientLoader as loader } from '#@/pages/routes/library-platform-rom.tsx'

/**
 * The player's saves of the game as one file, on its page: the game's own save with every emulator, its earlier
 * versions, and the snapshots
 */
export function SaveBackup() {
  const { t } = useTranslation()
  const { gameSave, rom, states } = useLoaderData<typeof loader>()

  if (!gameSave && states.length === 0) {
    return null
  }

  return (
    <div className='mt-3 flex items-center gap-2 border-t border-(--gray-5) pt-3' data-sn-section=''>
      <h2 className='text-base font-semibold'>{t('emulator.backup')}</h2>
      <span className='mr-auto truncate text-(--gray-11)'>{t('emulator.backupNote')}</span>
      <IconButton asChild variant='soft'>
        {/* The server names the file */}
        <a
          aria-label={t('emulator.downloadBackup')}
          download
          href={`/api/v1/roms/${encodeURIComponent(rom.id)}/saves_backup`}
          title={t('emulator.downloadBackup')}
        >
          <span className='icon-[mdi--archive-arrow-down] size-5' />
        </a>
      </IconButton>
    </div>
  )
}
