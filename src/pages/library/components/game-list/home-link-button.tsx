import { Button } from '@radix-ui/themes'
import { useTranslation } from 'react-i18next'
import { generatePath, Link } from 'react-router'
import { routes } from '#@/pages/routes.ts'

export function HomeLinkButton() {
  const { t } = useTranslation()
  // This button sits inside a sentence in every locale, so it's the solid variant — a clear call to action, not a
  // washed-out chip that reads as a glitch mid-sentence
  return (
    <Button asChild variant='solid'>
      <Link to={generatePath(routes.libraryHome)}>
        <span className='icon-[mdi--bookshelf]' /> {t('nav.home')}
      </Link>
    </Button>
  )
}
