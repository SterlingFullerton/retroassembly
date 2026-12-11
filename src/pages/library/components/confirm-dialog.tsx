import { AlertDialog, Button } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'

interface ConfirmDialogProps extends AlertDialog.RootProps {
  /** Where the focus goes once it's closed, for one opened without a trigger: prevent the default to place it */
  onCloseAutoFocus?: (event: Event) => void
  /** What's lost, in a line */
  description?: string
  /** Does what was asked about, once it's confirmed and the dialog has closed */
  onConfirm: () => unknown
  /** The question, naming what it's about */
  title: string
}

/**
 * Asks before something that can't be taken back, such as deleting a snapshot, in the app's own dialog: one the
 * arrow keys and a controller reach, which a browser's own confirm box isn't
 */
export function ConfirmDialog({
  description,
  onCloseAutoFocus,
  onConfirm,
  title,
  ...props
}: Readonly<ConfirmDialogProps>) {
  const { t } = useTranslation()

  return (
    <AlertDialog.Root {...props}>
      <AlertDialog.Content maxWidth='400px' onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialog.Title>{title}</AlertDialog.Title>
        {description ? <AlertDialog.Description size='2'>{description}</AlertDialog.Description> : null}
        <div className='mt-4 flex justify-end gap-3'>
          <AlertDialog.Cancel>
            <Button>
              <span className='icon-[mdi--close]' />
              {t('common.cancel')}
            </Button>
          </AlertDialog.Cancel>
          <AlertDialog.Action>
            <Button onClick={onConfirm} variant='soft'>
              <span className='icon-[mdi--delete]' />
              {t('common.delete')}
            </Button>
          </AlertDialog.Action>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Root>
  )
}
