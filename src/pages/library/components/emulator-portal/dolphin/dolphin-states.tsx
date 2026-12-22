import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { client, InferResponseType } from '#@/api/client.ts'
import { useDate } from '#@/pages/library/hooks/use-date.ts'
import { getFileUrl } from '#@/pages/library/utils/file.ts'
import { dolphinCore } from './use-dolphin-session-controller.ts'

type State = Extract<InferResponseType<typeof client.states.$get>, any[]>[number]

/**
 * The game's snapshots as pictures, the newest first: choosing one loads it and resumes. Only the Dolphin player's own
 * load in it, so any other's is shown greyed, with its emulator's name
 */
export function DolphinStates({
  onLoad,
  states,
}: Readonly<{ onLoad: (state: State) => Promise<void>; states: State[] | undefined }>) {
  const { t } = useTranslation()
  const { formatSavedAt } = useDate()
  const [loading, setLoading] = useState<string>()
  const [failed, setFailed] = useState(false)

  async function load(state: State) {
    if (loading) {
      return
    }
    setFailed(false)
    setLoading(state.id)
    try {
      await onLoad(state)
    } catch {
      setFailed(true)
    } finally {
      setLoading(undefined)
    }
  }

  if (states === undefined) {
    return <span className='icon-[svg-spinners--180-ring] size-6 self-center' />
  }
  return (
    <div className='flex flex-col gap-3' data-testid='dolphin-states'>
      {failed ? (
        <p className='text-sm text-[#ffc46b]' role='alert'>
          {t('error.loadSnapshotFailed')}
        </p>
      ) : null}
      {states.length === 0 ? (
        <div className='flex items-center justify-center gap-2 py-6 text-sm text-neutral-400'>
          <span className='icon-[mdi--database-outline] text-xl' />
          {t('empty.noSavedStates')}
        </div>
      ) : (
        <div className='grid grid-cols-2 gap-3'>
          {states.map((state) => {
            const loadable = state.core === dolphinCore
            return (
              <button
                className={clsx(
                  'flex min-w-0 flex-col gap-1.5 rounded-lg p-1.5 text-left outline-none hover:bg-white/10 focus:bg-(--accent-9) disabled:opacity-50',
                )}
                data-sn-enabled
                data-sn-focus-style={JSON.stringify({ opacity: 0 })}
                disabled={!loadable || Boolean(loading)}
                key={state.id}
                onClick={() => load(state)}
                type='button'
              >
                <span className='relative'>
                  <img
                    alt=''
                    className='aspect-4/3 w-full rounded-md bg-black object-contain'
                    loading='lazy'
                    src={getFileUrl(state.thumbnailFileId)}
                  />
                  {loading === state.id ? (
                    <span className='absolute inset-0 flex items-center justify-center'>
                      <span className='icon-[svg-spinners--180-ring] size-6' />
                    </span>
                  ) : null}
                  {loadable ? null : (
                    <span className='absolute right-0 bottom-0 rounded-tl-lg bg-black px-1 py-0.5 text-xs'>
                      {state.core}
                    </span>
                  )}
                </span>
                <span className='px-1 text-xs'>
                  {state.type === 'auto' ? `${t('emulator.autoSavedStates')}, ` : ''}
                  {formatSavedAt(state.createdAt)}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
