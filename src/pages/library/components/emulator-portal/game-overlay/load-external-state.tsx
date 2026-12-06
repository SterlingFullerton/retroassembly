import { Button } from '@radix-ui/themes'
import { fileOpen } from 'browser-fs-access'
import { range } from 'es-toolkit'
import { useTranslation } from 'react-i18next'
import useSWRMutation from 'swr/mutation'
import { useSession } from '#@/pages/library/components/emulator-portal/emulator-session-provider.tsx'
import { useNotice } from '#@/pages/library/hooks/use-notice.ts'
import { useGameOverlay } from '../hooks/use-game-overlay.ts'
import { useGameStates } from '../hooks/use-game-states.ts'

export function LoadExternalState() {
  const { t } = useTranslation()
  const { saveManualState } = useGameStates()
  const { hide } = useGameOverlay()
  const { emulator } = useSession()
  const notify = useNotice()

  // Kept as a snapshot if the player says so, from the note that it loaded: the game isn't held up for an answer
  async function keep(state: File) {
    try {
      await saveManualState({ state })
    } catch {
      notify(t('emulator.snapshotFailed'))
    }
  }

  const { isMutating: isImporting, trigger: handleClickLoadExternal } = useSWRMutation('importState', async () => {
    const state = await fileOpen({ extensions: ['.state', ...range(1, 10).map((i) => `.state${i}`)] })
    if (!state.size) {
      return
    }
    await emulator?.loadState(state)
    await hide()
    notify(t('emulator.externalStateLoaded'), {
      action: { label: t('emulator.keepAsSnapshot'), run: () => keep(state) },
      tone: 'info',
    })
  })

  return (
    <Button
      variant='ghost'
      loading={isImporting}
      onClick={() => handleClickLoadExternal()}
      className='bg-transparent! text-white!'
    >
      <span className='icon-[mdi--database-plus] size-5' />
      {t('emulator.loadExternalState')}
    </Button>
  )
}
