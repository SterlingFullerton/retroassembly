import { Button, Dialog } from '@radix-ui/themes'
import type { MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

/** The X at a dialog's top right that closes it; on a phone, where the dialog fills the screen, it clears the notch */
export function DialogCloseButton({
  disabled,
  onClick,
}: Readonly<{ disabled?: boolean; onClick?: (event: MouseEvent<HTMLButtonElement>) => void }>) {
  const { t } = useTranslation()
  return (
    <div className='dialog-close absolute top-6 right-6'>
      <Dialog.Close>
        <Button
          aria-label={t('common.close')}
          disabled={disabled}
          onClick={onClick}
          title={t('common.close')}
          type='button'
          variant='ghost'
        >
          <span className='icon-[mdi--close] size-5' />
        </Button>
      </Dialog.Close>
    </div>
  )
}
