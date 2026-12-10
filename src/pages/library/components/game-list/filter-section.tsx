import { type PropsWithChildren, useId } from 'react'

/** A filter in the filters panel: its name, and its choices under it */
export function FilterSection({ children, title }: Readonly<PropsWithChildren<{ title: string }>>) {
  const id = useId()
  return (
    <section aria-labelledby={id} className='flex flex-col gap-2'>
      <h3 className='text-sm font-semibold text-(--gray-11)' id={id}>
        {title}
      </h3>
      {children}
    </section>
  )
}
