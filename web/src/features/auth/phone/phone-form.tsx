import { zodResolver } from '@hookform/resolvers/zod'
import { CircleHelp, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useStatus } from '@/hooks/use-status'
import { AuthOperationError } from '@/lib/secure-verification'

import { LegalConsent } from '../components/legal-consent'
import { useAuthRedirect } from '../hooks/use-auth-redirect'
import {
  normalizeCNMobile,
  phoneAccess,
  type PhoneFields,
  type AuthMode,
} from './phone-api'
import { PhoneCap } from './phone-cap'
import { useCode } from './use-code'
import { usePhoneCap } from './use-phone-cap'

export function PhoneForm({
  registering,
  redirectTo,
}: {
  registering: boolean
  redirectTo?: string
}) {
  const { t } = useTranslation()
  const { status } = useStatus()
  const { handleLoginResult } = useAuthRedirect()
  const [agreed, setAgreed] = useState(false)
  const [preferCode, setPreferCode] = useState(false)
  const allowPassword = status?.password_login_enabled !== false
  const loginMode = preferCode || !allowPassword ? 'login' : 'password'
  const mode: AuthMode = registering ? 'register' : loginMode
  const needsCode = mode !== 'password'
  const smsUnavailable = needsCode && status?.phone_sms_enabled === false
  let smsUnavailableMessage = t(
    'SMS is not enabled yet. Contact the administrator.'
  )
  if (registering) {
    smsUnavailableMessage = t(
      'SMS is not enabled yet. Registration requires an SMS code.'
    )
  } else if (allowPassword) {
    smsUnavailableMessage = t(
      'SMS is not enabled yet. Use your mobile number and password.'
    )
  }
  const consentRequired = Boolean(
    status?.user_agreement_enabled || status?.privacy_policy_enabled
  )
  const schema = z.object({
    phone: z
      .string()
      .refine(
        (v) => !!normalizeCNMobile(v),
        t('Enter an 11-digit mainland China mobile number.')
      ),
    password: z
      .string()
      .refine(
        (v) =>
          mode === 'login' ||
          (registering
            ? [...v].length >= 8 && [...v].length <= 128
            : v.length > 0),
        registering
          ? t('Use 8 to 128 characters for your password.')
          : t('Please enter your password')
      ),
    code: z
      .string()
      .refine(
        (v) => !needsCode || /^\d{6}$/.test(v),
        t('Enter the 6-digit SMS code.')
      ),
  })
  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
    clearErrors,
    setValue,
    setFocus,
  } = useForm<PhoneFields>({
    resolver: zodResolver(schema),
    defaultValues: { phone: '', password: '', code: '' },
  })
  const mobile = watch('phone')
  const sms = useCode(mobile, registering ? 'register' : 'login')
  const cap = usePhoneCap(mode, normalizeCNMobile(mobile))
  const busy = isSubmitting || sms.sending
  let sendLabel = sms.token || sms.expired ? t('Resend code') : t('Get code')
  if (sms.remaining > 0) {
    sendLabel = t('Resend in {{count}}s', { count: sms.remaining })
  }
  if (sms.sending) sendLabel = t('Sending…')
  const loginLabel = needsCode ? t('Sign in with one tap') : t('Sign in')
  const activeError =
    sms.error ||
    (needsCode && sms.expired ? t('The code has expired. Get a new one.') : '')
  const verification = (
    <PhoneCap
      cap={cap}
      busy={busy}
      codeSent={needsCode && !!sms.token}
      canResend={!sms.remaining}
      onStart={() => sms.setError('')}
    />
  )
  function changeMode(toCode: boolean) {
    if (busy || preferCode === toCode) return
    setPreferCode(toCode)
    setValue('password', '')
    setValue('code', '')
    clearErrors()
    sms.setError('')
  }

  async function submit(data: PhoneFields) {
    if (sms.sending || smsUnavailable) return
    sms.setError('')
    if (consentRequired && !agreed) {
      sms.setError(t('Please agree to the legal terms first'))
      return
    }
    if (needsCode && !sms.token) {
      sms.setError(t('Request a verification code for this number first.'))
      return
    }
    const capToken = needsCode ? '' : cap.take()
    if (!needsCode && !capToken) return
    try {
      const res = await phoneAccess(
        mode,
        data,
        sms.token,
        !!status?.password_login_encryption_enabled,
        agreed,
        capToken
      )
      if (!res.success) {
        sms.setError(res.message || t('Login failed'))
        return
      }
      setValue('password', '')
      setValue('code', '')
      if (await handleLoginResult(res.data, redirectTo)) {
        toast.success(registering ? t('Account created') : t('Welcome back!'))
      }
    } catch (err) {
      sms.setError(
        AuthOperationError.from(err, t('Please try again later.')).message
      )
    } finally {
      if (!needsCode) cap.finish()
    }
  }
  const send = async () => {
    if (busy || smsUnavailable || sms.remaining > 0) return
    if (!normalizeCNMobile(watch('phone'))) {
      setFocus('phone')
      sms.setError(t('Enter an 11-digit mainland China mobile number.'))
      return
    }
    clearErrors('phone')
    if (consentRequired && !agreed) {
      sms.setError(t('Please agree to the legal terms first'))
      return
    }
    sms.setError('')
    const capToken = cap.take()
    if (!capToken) return
    setValue('code', '')
    clearErrors('code')
    try {
      if (await sms.send(agreed, capToken)) setFocus('code')
    } finally {
      cap.finish()
    }
  }
  return (
    <form className='cx-access-form' onSubmit={handleSubmit(submit)} noValidate>
      {!registering && allowPassword && (
        <div
          className='cx-access-tabs'
          role='group'
          aria-label={t('Sign-in method')}
        >
          <button
            type='button'
            disabled={busy}
            aria-pressed={!needsCode}
            onClick={() => changeMode(false)}
          >
            {t('Password sign-in')}
          </button>
          <button
            type='button'
            disabled={busy}
            aria-pressed={needsCode}
            onClick={() => changeMode(true)}
          >
            {t('SMS sign-in')}
          </button>
        </div>
      )}
      <div className='cx-access-field'>
        <Label htmlFor='cx-mobile'>{t('Mobile number')}</Label>
        <div className='cx-access-control' data-invalid={!!errors.phone}>
          <span className='cx-country' aria-label={t('Mainland China')}>
            +86
          </span>
          <Input
            id='cx-mobile'
            type='tel'
            autoComplete='tel-national'
            inputMode='tel'
            placeholder={t('Enter mobile number')}
            maxLength={20}
            readOnly={busy}
            aria-invalid={!!errors.phone}
            aria-describedby={errors.phone ? 'cx-phone-error' : undefined}
            {...register('phone', {
              onChange: (event) => {
                setValue('code', '')
                const value = event.target.value as string
                const national = normalizeCNMobile(value)
                if (national && national !== value) setValue('phone', national)
              },
            })}
          />
        </div>
        {errors.phone && (
          <p role='alert' id='cx-phone-error'>
            {errors.phone.message}
          </p>
        )}
      </div>
      {needsCode && verification}
      {needsCode && (
        <div className='cx-access-field'>
          <div className='flex items-center gap-1'>
            <Label htmlFor='cx-otp'>{t('SMS verification code')}</Label>
            <Popover>
              <PopoverTrigger
                type='button'
                aria-label={t('About SMS verification')}
                className='inline-flex size-5 items-center justify-center text-slate-500 hover:text-blue-600'
              >
                <CircleHelp size={15} aria-hidden='true' />
              </PopoverTrigger>
              <PopoverContent
                align='start'
                side='top'
                className='max-w-[84vw] p-4 text-sm leading-6'
              >
                {!registering && (
                  <p>{t('Use the mobile number linked to your account.')}</p>
                )}
                <p>
                  {t(
                    'SMS may be intercepted if a SIM is replaced. Enable two-factor authentication for additional protection.'
                  )}
                </p>
              </PopoverContent>
            </Popover>
          </div>
          <div className='cx-access-control' data-invalid={!!errors.code}>
            <Input
              id='cx-otp'
              inputMode='numeric'
              autoComplete='one-time-code'
              placeholder={t('Enter SMS code')}
              maxLength={6}
              readOnly={busy}
              aria-invalid={!!errors.code}
              aria-describedby={errors.code ? 'cx-code-error' : undefined}
              {...register('code', { onChange: () => sms.setError('') })}
            />
            <button
              type='button'
              className='cx-access-send'
              onClick={() => void send()}
              disabled={
                busy ||
                smsUnavailable ||
                sms.remaining > 0 ||
                cap.state === 'pending'
              }
            >
              {sendLabel}
            </button>
          </div>
          {errors.code && (
            <p role='alert' id='cx-code-error'>
              {errors.code.message}
            </p>
          )}
          {smsUnavailable && (
            <p className='cx-sms-note' role='status'>
              {smsUnavailableMessage}
            </p>
          )}
          {!errors.code && sms.notice && !activeError && (
            <p role='status'>{sms.notice}</p>
          )}
        </div>
      )}
      {mode !== 'login' && (
        <div className='cx-access-field'>
          <Label htmlFor='cx-password'>
            {registering ? t('Set password') : t('Password')}
          </Label>
          <div className='cx-access-control' data-invalid={!!errors.password}>
            <PasswordInput
              id='cx-password'
              autoComplete={registering ? 'new-password' : 'current-password'}
              placeholder={
                registering
                  ? t('Set a password of 8 to 128 characters')
                  : t('Enter password')
              }
              readOnly={busy}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'cx-pass-error' : undefined}
              {...register('password', { onChange: () => sms.setError('') })}
            />
          </div>
          {errors.password && (
            <p role='alert' id='cx-pass-error'>
              {errors.password.message}
            </p>
          )}
        </div>
      )}
      {!needsCode && verification}
      <LegalConsent
        status={status}
        checked={agreed}
        onCheckedChange={(v) => {
          setAgreed(v)
          sms.setError('')
        }}
        className='cx-access-consent'
      />
      {activeError && (
        <p role='alert' className='cx-access-error'>
          {activeError}
        </p>
      )}
      <Button
        type='submit'
        className='cx-access-submit'
        disabled={
          busy || smsUnavailable || (!needsCode && cap.state === 'pending')
        }
      >
        {isSubmitting && (
          <Loader2 className='animate-spin' aria-hidden='true' />
        )}
        {registering ? t('Register and sign in') : loginLabel}
      </Button>
    </form>
  )
}
