import { Select, Switch } from '@radix-ui/themes'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import {
  getStorageSettingsSnapshot,
  parseStorageSettings,
  setStorageSettings,
  storageDayChoices,
  storageLimits,
  subscribeStoredGames,
} from '#@/emulator/game-storage.ts'
import { formatBytes } from '#@/utils/client/format-bytes.ts'

/** How games are kept on this device, as it changes */
export function useStorageSettings() {
  const kept = useSyncExternalStore(subscribeStoredGames, getStorageSettingsSnapshot, () => '')
  return parseStorageSettings(kept)
}

/**
 * How games are kept on this device: whether they are, the most room they may take, and how long one stays without
 * being played. In Settings and in the Device storage dialog. `onChange` is called once a change has been applied,
 * games removed with it
 */
export function StorageOptions({ onChange }: Readonly<{ onChange?: () => void }>) {
  const { i18n, t } = useTranslation()
  const { days, enabled, limit } = useStorageSettings()

  async function change(next: Parameters<typeof setStorageSettings>[0]) {
    await setStorageSettings(next)
    onChange?.()
  }

  function dayCount(count: number) {
    return new Intl.NumberFormat(i18n.language, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(count)
  }

  return (
    <div className='flex flex-col divide-y divide-(--gray-a4) *:py-2.5'>
      <div>
        <label className='flex w-full items-center justify-between gap-2'>
          <span>{t('storage.keepGames')}</span>
          <Switch checked={enabled} onCheckedChange={(checked) => change({ enabled: checked })} />
        </label>
        <div className='text-xs text-(--gray-11)'>{t('storage.keepGamesNote')}</div>
      </div>
      <div className='flex items-center justify-between gap-2'>
        <span>{t('storage.limit')}</span>
        <Select.Root onValueChange={(value) => change({ limit: Number(value) })} value={String(limit)}>
          <Select.Trigger aria-label={t('storage.limit')} disabled={!enabled} />
          <Select.Content>
            {storageLimits.map((size) => (
              <Select.Item key={size} value={String(size)}>
                {formatBytes(size, i18n.language)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>
      </div>
      <div className='flex items-center justify-between gap-2'>
        <span>{t('storage.removeAfter')}</span>
        <Select.Root onValueChange={(value) => change({ days: Number(value) })} value={String(days)}>
          <Select.Trigger aria-label={t('storage.removeAfter')} disabled={!enabled} />
          <Select.Content>
            {storageDayChoices.map((count) => (
              <Select.Item key={count} value={String(count)}>
                {count === 0 ? t('storage.never') : dayCount(count)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>
      </div>
    </div>
  )
}
