import { useSetAtom } from 'jotai'
import { noticeAtom } from '#@/pages/atoms.ts'

let lastId = 0

/**
 * Says, over the page for a few seconds, that something the user just did failed; or, with `tone: 'info'`, what the app
 * just did for them, with a button to take it back
 */
export function useNotice() {
  const setNotice = useSetAtom(noticeAtom)

  return function notify(
    message: string,
    {
      action,
      at,
      tone,
    }: { action?: { label: string; run: () => unknown }; at?: 'bottom' | 'top'; tone?: 'error' | 'info' } = {},
  ) {
    lastId += 1
    setNotice({ action, at, id: lastId, message, tone })
  }
}
