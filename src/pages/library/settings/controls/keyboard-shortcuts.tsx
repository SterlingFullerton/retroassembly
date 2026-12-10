import { clsx } from 'clsx'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { defaultPreference } from '#@/constants/preference.ts'
import { keyName } from '#@/input/hints.ts'
import {
  bindHotkey,
  bindNavigationKey,
  type HotkeyName,
  hotkeyNames,
  type NavigationKeyName,
  navigationKeyNames,
  playsGameButton,
} from '#@/input/navigation-keys.ts'
import { useInputMapping } from '#@/pages/library/hooks/use-input-mapping.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'
import { UpdateButton } from '../update-button.tsx'
import { BindingButton } from './binding-button.tsx'
import { BindingPrompt } from './binding-prompt.tsx'
import { ControlRow } from './control-row.tsx'
import { useBindingListener } from './use-binding-listener.ts'

type ShortcutName = HotkeyName | NavigationKeyName

const rows: { iconClass: string; label: string; name: ShortcutName }[][] = [
  [
    { iconClass: 'icon-[mdi--arrow-up]', label: 'input.up', name: '$up' },
    { iconClass: 'icon-[mdi--arrow-down]', label: 'input.down', name: '$down' },
    { iconClass: 'icon-[mdi--arrow-left]', label: 'input.left', name: '$left' },
    { iconClass: 'icon-[mdi--arrow-right]', label: 'input.right', name: '$right' },
    { iconClass: 'icon-[mdi--check]', label: 'common.confirm', name: '$confirm' },
    { iconClass: 'icon-[mdi--arrow-u-left-top]', label: 'common.cancel', name: '$cancel' },
  ],
  [
    { iconClass: 'icon-[mdi--pause]', label: 'emulator.pause', name: '$pause' },
    { iconClass: 'icon-[mdi--rewind]', label: 'emulator.rewind', name: 'input_rewind' },
    { iconClass: 'icon-[mdi--fast-forward]', label: 'emulator.fastForward', name: 'input_hold_fast_forward' },
  ],
]
const titles = ['nav.library', 'input.whilePlaying']

function isNavigationKey(name: ShortcutName): name is NavigationKeyName {
  return navigationKeyNames.includes(name as NavigationKeyName)
}

/**
 * The keyboard's keys that aren't a console's buttons: moving around the library, and pausing, rewinding and
 * fast-forwarding a game. A console's buttons are given keys on the console's own page. A row is pressed, then given its
 * key
 */
export function KeyboardShortcuts() {
  const { t } = useTranslation()
  const { isLoading, preference, update } = usePreference()
  const { navigationKeys } = useInputMapping()
  const mapping: Record<string, null | string | undefined> = preference.input.keyboardMapping
  const [listening, setListening] = useState<ShortcutName>()
  // A key the waiting shortcut was refused, as it plays a game button
  const [refused, setRefused] = useState<string>()
  const actions = useRef<HTMLSpanElement>(null)

  function valueOf(name: ShortcutName) {
    return isNavigationKey(name) ? navigationKeys[name] : (mapping[name] ?? '')
  }

  function stopListening() {
    setListening(undefined)
    setRefused(undefined)
  }

  async function bind(key: string) {
    const name = listening
    if (!name || isLoading) {
      return
    }
    if (!isNavigationKey(name) && playsGameButton(mapping, key, preference.input.consoleKeys)) {
      setRefused(key)
      return
    }
    stopListening()
    const changes = isNavigationKey(name)
      ? bindNavigationKey(navigationKeys, name, key)
      : bindHotkey(mapping, name, key)
    await update({ input: { keyboardMapping: { ...mapping, ...changes } } })
  }

  useBindingListener({
    actions,
    listening: Boolean(listening),
    onKey: bind,
    onStop: stopListening,
    // Escape pauses until another key is chosen, so it can be given back to Pause
    takesEscape: listening === '$pause',
  })

  const defaults: Record<string, string> = defaultPreference.input.keyboardMapping
  const reset = {
    ...mapping,
    ...Object.fromEntries(navigationKeyNames.map((name) => [name, null])),
    ...Object.fromEntries(hotkeyNames.map((name) => [name, defaults[name]])),
  }

  return (
    <div className='flex flex-col gap-4 py-2'>
      <div className='grid grid-cols-1 gap-x-10 lg:grid-cols-2'>
        {rows.map((group, index) => (
          <div key={titles[index]}>
            <div className='mb-1 text-xs font-semibold tracking-wider text-(--gray-11) uppercase max-lg:mt-4 max-lg:first:mt-0'>
              {t(titles[index])}
            </div>
            {group.map(({ iconClass, label, name }) => {
              const value = valueOf(name)
              const waiting = listening === name
              return (
                <ControlRow
                  icon={<span className={clsx('size-6', iconClass)} />}
                  key={name}
                  note={
                    waiting ? (
                      <BindingPrompt
                        actions={actions}
                        disabled={isLoading}
                        message={
                          refused
                            ? t('settings.keyPlaysGameButton', { key: keyName(refused) })
                            : t('settings.pressKeyFor', { button: t(label) })
                        }
                        onCancel={stopListening}
                        onClear={() => bind('')}
                        refused={Boolean(refused)}
                      />
                    ) : null
                  }
                  text={t(label)}
                >
                  <BindingButton
                    label={t(label)}
                    listening={waiting}
                    onPick={() => {
                      setRefused(undefined)
                      setListening(waiting ? undefined : name)
                    }}
                    value={value ? keyName(value) : ''}
                  />
                </ControlRow>
              )
            })}
          </div>
        ))}
      </div>

      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span className='text-xs text-(--gray-11)'>{t('settings.gameButtonsOnConsolePages')}</span>
        <UpdateButton preference={{ input: { keyboardMapping: reset } }}>
          <span className='icon-[mdi--undo]' />
          {t('emulator.resetToDefaults')}
        </UpdateButton>
      </div>
    </div>
  )
}
