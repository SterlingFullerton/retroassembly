import { Checkbox, DropdownMenu } from '@radix-ui/themes'
import { clsx } from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { client, parseResponse } from '#@/api/client.ts'
import { routes } from '#@/pages/routes.ts'
import { useGameSelection, usePristine } from '../../atoms.ts'
import { useGameActions } from '../../hooks/use-game-actions.ts'
import { DeleteDialog } from '../delete-dialog.tsx'

export function GameEntryDropdownMenu({ rom }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { actions } = useGameActions()
  const [menuOpen, setMenuOpen] = useState(false)
  const [pristine] = usePristine()
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const { selected, selecting, setSelected } = useGameSelection(rom.id)
  // Deleting the game, or on the history page removing it from the history
  const deleteAction = actions.find(({ name }) => name === 'delete')

  async function deleteGame() {
    const param = { id: rom.id }
    const romEndpoint = client.roms[':id']
    await (deleteAction?.type === 'launch_records'
      ? parseResponse(romEndpoint.launch_records.$delete({ param }))
      : parseResponse(romEndpoint.$delete({ param })))
  }

  function handleCheckedChange(checked: boolean) {
    setSelected(checked)
  }

  function handleClickSelect() {
    setSelected(true)
  }

  function handleClickDelete() {
    setDeleteDialogOpen(true)
  }

  function handleClick(name: string) {
    const handlers = { delete: handleClickDelete, select: handleClickSelect }
    const handler = handlers[name]
    handler?.()
  }

  // Nothing to offer: a game in the library, to someone who can't delete games
  if (actions.length === 0) {
    return
  }

  if (pathname === routes.libraryHome) {
    return
  }

  if (selecting) {
    return (
      <div className='absolute top-1 right-1 z-1'>
        <Checkbox checked={selected} onCheckedChange={handleCheckedChange} value={rom.id} />
      </div>
    )
  }

  return (
    <>
      <DropdownMenu.Root onOpenChange={setMenuOpen} open={menuOpen}>
        <DropdownMenu.Trigger>
          {/* Beside the heart on the console line, drawn as it is, so nothing covers the game's art. With a mouse it
              shows while the pointer is over the game, or the game has the focus while moving with the keys; on a touch
              screen, always */}
          <button
            aria-label={t('common.menu')}
            className={clsx(
              'taps-in-pass-through flex size-8 shrink-0 items-center justify-center rounded-full text-(--gray-9) transition-opacity hover:bg-(--accent-3) hover:text-(--accent-9)',
              menuOpen
                ? 'bg-(--accent-3) text-(--accent-9)'
                : [
                    '[@media(hover:hover)]:lg:opacity-0 [@media(hover:hover)]:lg:group-hover:opacity-100',
                    { '[@media(hover:hover)]:lg:group-focus-within:opacity-100': !pristine },
                  ],
            )}
            data-sn-skip=''
            title={t('common.menu')}
            type='button'
          >
            <span className='icon-[mdi--more-vert] size-5 lg:size-[18px]' />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content>
          {actions.map((action) => (
            <DropdownMenu.Item color={action.color} key={action.name} onClick={() => handleClick(action.name)}>
              <span className={action.icon} />
              {action.text}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Root>

      {deleteAction ? (
        <DeleteDialog
          description={deleteAction.confirmDescription}
          onConfirm={deleteGame}
          onOpenChange={setDeleteDialogOpen}
          open={deleteDialogOpen}
          title={deleteAction.text}
        />
      ) : null}
    </>
  )
}
