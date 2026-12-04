import { useAtom, useSetAtom } from 'jotai'
import { useMemo } from 'react'
import useSWRMutation from 'swr/mutation'
import { client, type InferRequestType, parseResponse } from '#@/api/client.ts'
import { defaultPreference, type PreferenceSnippet } from '#@/constants/preference.ts'
import { preferenceAtom, preferenceSaveFailedAtom } from '#@/pages/atoms.ts'
import { saveDeviceSettings, useDeviceSettings, withDeviceSettings } from './device-settings.ts'

const { $post } = client.preference

export function usePreference() {
  const [preference, setPreference] = useAtom(preferenceAtom)
  const setSaveFailed = useSetAtom(preferenceSaveFailedAtom)

  const { isMutating: isLoading, trigger } = useSWRMutation(
    { endpoint: 'preference', method: 'post' },
    (_key, { arg: json }: { arg: InferRequestType<typeof $post>['json'] }) => $post({ json }),
  )

  // Each emulator's options and the shaders are this device's (see device-settings.ts); the rest are the account's
  const device = useDeviceSettings()
  const shown = useMemo(() => withDeviceSettings(preference || defaultPreference, device), [preference, device])

  async function update(change: PreferenceSnippet) {
    const value = saveDeviceSettings(change)
    if (!value) {
      return shown
    }
    if (value) {
      // A change that doesn't reach the server leaves its control as it was; the settings say why (see the dialog's
      // note). It's still thrown, for whoever asked to stop there
      let newPreference
      try {
        newPreference = await parseResponse(trigger(value))
      } catch (error) {
        setSaveFailed(true)
        throw error
      }
      setSaveFailed(false)
      setPreference(newPreference)
      return withDeviceSettings(newPreference, device)
    }
    return preference
  }

  return { isLoading, preference: shown, setPreference, update }
}
