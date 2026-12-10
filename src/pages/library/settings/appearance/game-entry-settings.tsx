import { RadioCards, Select, Switch } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { camelCase } from 'es-toolkit'
import { useTranslation } from 'react-i18next'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { chooseOnlyWhenPressed } from '#@/pages/library/utils/spatial-navigation.ts'
import { SettingsTitle } from '../settings-title.tsx'

export function GameEntrySettings() {
  const { t } = useTranslation()
  const { isLoading, preference, update } = usePreference()

  return (
    <div>
      <SettingsTitle>{t('settings.display')}</SettingsTitle>
      <div>
        <div className='flex flex-col divide-y divide-(--gray-a4) *:py-2.5'>
          <label className='flex flex-col gap-2'>
            <SettingsTitle className='text-base font-normal'>{t('settings.gameCoverSize')}</SettingsTitle>
            {/* Sized by its own width rather than the screen's: a column of two on a wide screen is as narrow as a tablet */}
            <div className='@container'>
              <RadioCards.Root
                // One row of five everywhere; where the names don't fit, each shows only its size letters, and the chosen
                // one is named below
                columns={{ initial: '5', md: '6' }}
                onValueChange={(value) => update({ ui: { libraryCoverSize: value } })}
                size='1'
                value={preference.ui.libraryCoverSize}
              >
                {['extra-small', 'small', 'medium', 'large', 'extra-large'].map((size) => (
                  <RadioCards.Item key={size} onFocus={chooseOnlyWhenPressed} value={size}>
                    <div className='flex items-center justify-center gap-1 @min-[50rem]:justify-start'>
                      <span
                        className={clsx(
                          'text-2xl',
                          {
                            'extra-large': 'icon-[mdi--size-extra-large]',
                            'extra-small': 'icon-[mdi--size-extra-small]',
                            large: 'icon-[mdi--size-large]',
                            medium: 'icon-[mdi--size-medium]',
                            small: 'icon-[mdi--size-small]',
                          }[size],
                        )}
                      />
                      <span className='capitalize @max-[50rem]:hidden'>
                        {t(['common', camelCase(['size', size].join('-'))].join('.'))}
                      </span>
                    </div>
                  </RadioCards.Item>
                ))}
              </RadioCards.Root>
              <div className='mt-1 text-center text-xs text-(--gray-11) capitalize @min-[50rem]:hidden'>
                {t(['common', camelCase(['size', preference.ui.libraryCoverSize].join('-'))].join('.'))}
              </div>
            </div>
          </label>

          <label className='flex items-center justify-between gap-2'>
            <SettingsTitle className='mb-0 text-base font-normal'>{t('settings.showGameTitles')}</SettingsTitle>
            <Switch
              checked={preference.ui.showTitle}
              disabled={isLoading}
              onCheckedChange={(checked) => update({ ui: { showTitle: checked } })}
            />
          </label>

          {preference.ui.showTitle ? (
            <label className='flex items-center justify-between gap-2'>
              <SettingsTitle className='mb-0 text-base font-normal'>{t('settings.showDistrict')}</SettingsTitle>
              <Switch
                checked={preference.ui.showDistrictOnTitle}
                disabled={isLoading}
                onCheckedChange={(checked) => update({ ui: { showDistrictOnTitle: checked } })}
              />
            </label>
          ) : null}

          <label className='flex items-center justify-between gap-2'>
            <SettingsTitle className='mb-0 text-base font-normal'>{t('settings.showFocusIndicators')}</SettingsTitle>
            <Select.Root
              onValueChange={(value) => update({ ui: { showFocusIndicators: value } })}
              size='2'
              value={preference.ui.showFocusIndicators}
            >
              <Select.Trigger />
              <Select.Content>
                <Select.Item value='auto'>{t('common.auto')}</Select.Item>
                <Select.Item value='always'>{t('common.always')}</Select.Item>
                <Select.Item value='never'>{t('common.never')}</Select.Item>
              </Select.Content>
            </Select.Root>
          </label>
        </div>
      </div>
    </div>
  )
}
