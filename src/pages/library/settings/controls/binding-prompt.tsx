import { Button } from '@radix-ui/themes'
import { clsx } from 'clsx'
import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'

/** Under a row that's waiting: what to press, or why a key was refused, and the ways out */
export function BindingPrompt({
  actions,
  disabled = false,
  message,
  onCancel,
  onClear,
  refused = false,
}: Readonly<{
  actions: RefObject<HTMLSpanElement | null>
  disabled?: boolean
  message: string
  onCancel: () => void
  onClear: () => void
  refused?: boolean
}>) {
  const { t } = useTranslation()
  return (
    <div className='mt-1.5 flex flex-wrap items-center justify-end gap-2 text-xs'>
      <output className={clsx(refused ? 'text-(--red-11)' : 'text-(--gray-11)')}>{message}</output>
      <span className='flex gap-2' ref={actions}>
        <Button disabled={disabled} onClick={onClear} size='1' type='button' variant='soft'>
          <span className='icon-[mdi--close]' />
          {t('common.clear')}
        </Button>
        <Button onClick={onCancel} size='1' type='button' variant='soft'>
          {t('common.cancel')}
        </Button>
      </span>
    </div>
  )
}
