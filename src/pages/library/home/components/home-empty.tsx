import { useTranslation } from 'react-i18next'
import { metadata } from '#@/constants/metadata.ts'
import { GetStartedLine } from '../../components/get-started-line.tsx'
import { UploadSelectButton } from '../../platform/components/upload-select-button.tsx'

export function HomeEmpty() {
  const { t } = useTranslation()
  return (
    <div className='mt-20 flex flex-col items-center justify-center gap-2 py-16 text-sm lg:text-xl'>
      <span className='icon-[mdi--package-variant] size-32 text-zinc-300' />
      <div className='text-(--gray-11)'>
        {t('home.welcomeTitle', {
          title: metadata.title,
        })}
      </div>
      <div className='inline-flex items-center gap-2.5 text-(--gray-11)'>
        {/* The button is the sentence's verb, sitting inside it in every locale's word order, so it's the solid
            variant — a clear call to action, not a washed-out chip that reads as a glitch mid-sentence */}
        <GetStartedLine button={<UploadSelectButton variant='solid' />} />
      </div>
    </div>
  )
}
