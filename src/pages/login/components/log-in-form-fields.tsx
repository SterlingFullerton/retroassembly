import { useTranslation } from 'react-i18next'
import { AccountFormField } from '#@/pages/components/account-form-field.tsx'
import { minPasswordLength } from '#@/pages/components/min-password-length.ts'

export function LoginFormFields({ register = false }: Readonly<{ register?: boolean }>) {
  const { t } = useTranslation()

  return (
    <>
      <AccountFormField
        autoComplete='username'
        autoFocus
        description={register ? t('auth.usernameExamples') : ''}
        iconClass='icon-[mdi--user-card-details]'
        label={t('auth.username')}
        name='username'
      />

      <AccountFormField
        autoComplete={register ? 'new-password' : 'current-password'}
        description={register ? t('auth.passwordRecommendation') : ''}
        iconClass='icon-[mdi--password]'
        label={t('auth.password')}
        minLength={register ? minPasswordLength : undefined}
        name='password'
        type='password'
      />

      {register ? (
        <AccountFormField
          autoComplete='new-password'
          iconClass='icon-[mdi--password-check]'
          label={t('auth.repeatPassword')}
          name='repeat_password'
          type='password'
        />
      ) : null}
    </>
  )
}
