import { useTranslation } from 'react-i18next'
import { minPasswordLength, usernameRule } from '#@/constants/auth.ts'
import { AccountFormField } from '#@/pages/components/account-form-field.tsx'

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
        {...(register ? { ...usernameRule, title: t('auth.usernameRule') } : {})}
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
