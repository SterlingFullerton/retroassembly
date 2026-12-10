import { Button } from '@radix-ui/themes'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'

interface FilterOptionProps {
  children: ReactNode
  disabled?: boolean
  pressed: boolean
  /** The list's address with this choice made, or taken back */
  to: string
}

/**
 * A choice in the filters panel. Choosing one changes the list behind the panel at once, in place of the address before
 * it, so Back leaves the list rather than undoing the choices one by one
 */
export function FilterOption({ children, disabled, pressed, to }: Readonly<FilterOptionProps>) {
  const navigate = useNavigate()

  async function choose() {
    await navigate(to, { preventScrollReset: true, replace: true })
  }

  return (
    <Button
      aria-pressed={pressed}
      color={pressed ? undefined : 'gray'}
      disabled={disabled}
      onClick={choose}
      type='button'
      variant={pressed ? 'solid' : 'soft'}
    >
      {children}
    </Button>
  )
}
