import { Smartphone } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Turnstile } from '@/components/turnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { normalizeCNMobile } from '@/features/auth/phone/phone-api'
import { useCode } from '@/features/auth/phone/use-code'
import { SecureVerificationDialog } from '@/features/auth/secure-verification'
import type { AccountSecurityResult } from '@/features/profile/types'
import { api } from '@/lib/api'
import { authResult, authRequestOptions } from '@/lib/secure-verification'

import {
  useAccountSecurity,
  usePhoneBindingStatus,
} from '../hooks/use-account-security'

export function PhoneBinding({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const security = useAccountSecurity()
  const sms = useCode(phone, 'bind')
  const state = usePhoneBindingStatus(security.sessionKey)
  const bound = !!state.data?.bound
  let bindingStatus = bound ? t('Bound') : t('Not bound')
  if (state.isLoading) bindingStatus = t('Loading...')
  if (state.isError) bindingStatus = t('Please try again later.')
  function close() {
    security.cancel()
    setOpen(false)
    setCode('')
    setPhone('')
    sms.clearChallenge()
  }
  async function submit() {
    if (!sms.token || !/^\d{6}$/.test(code)) {
      sms.setError(
        sms.token
          ? t('Enter the 6-digit SMS code.')
          : t('Request a verification code for this number first.')
      )
      return
    }
    const result = await security.run(async (signal) => {
      const proof = await security.verify(
        {
          scope: 'account.binding.bind',
          context: {
            provider: 'cxy_phone',
            code: sms.token,
          },
        },
        signal
      )
      return authResult<AccountSecurityResult & { bound: boolean }>(
        api.post(
          '/api/user/phone/bind',
          { phone: normalizeCNMobile(phone), code, flow_token: sms.token },
          {
            ...authRequestOptions,
            signal,
            singleUseAuthorization: true,
            acceptAuthRotation: true,
            headers: { 'X-Security-Proof': proof },
          }
        )
      )
    })
    if (result) {
      toast.success(
        bound ? t('Mobile number updated') : t('Mobile number linked')
      )
      close()
      await state.refetch()
    }
  }
  return (
    <li
      aria-label={t('Mobile number')}
      className='flex min-w-0 items-center justify-between gap-2 rounded-lg border px-2.5 py-2'
    >
      <div className='flex items-center gap-2'>
        <div className='bg-muted rounded-md p-1.5'>
          <Smartphone className='size-4' />
        </div>
        <div>
          <p className='text-sm font-medium'>{t('Mobile number')}</p>
          <p className='text-muted-foreground text-xs'>{bindingStatus}</p>
        </div>
      </div>
      <Button
        size='sm'
        variant={bound ? 'ghost' : 'outline'}
        type='button'
        disabled={disabled || !state.data || security.pending}
        onClick={() => setOpen(true)}
      >
        {bound ? t('Change') : t('Bind')}
      </Button>
      <Dialog
        open={open && !security.showVerification}
        onOpenChange={(v) => {
          if (!v && !security.pending) close()
        }}
        title={bound ? t('Change mobile number') : t('Link mobile number')}
        description={
          bound
            ? t(
                'Verify the new number before switching. Your password stays the same.'
              )
            : t('Sign in with a password or SMS code.')
        }
        contentClassName='sm:max-w-md'
        footer={
          <>
            <Button
              type='button'
              variant='outline'
              disabled={security.pending}
              onClick={close}
            >
              {t('Cancel')}
            </Button>
            <Button
              type='button'
              disabled={security.pending || sms.sending}
              onClick={() => void submit()}
            >
              {bound ? t('Verify and change') : t('Verify and link')}
            </Button>
          </>
        }
      >
        <p className='text-muted-foreground text-sm'>
          {t('Other devices will need to sign in again.')}
        </p>
        <div className='grid gap-3'>
          <PhoneCodeFields
            id='phone-bind'
            label={`${t('Mobile number')} +86`}
            phone={phone}
            code={code}
            setPhone={setPhone}
            setCode={setCode}
            sms={sms}
            busy={security.pending}
          />
          <p className='text-muted-foreground text-xs leading-relaxed'>
            {t(
              'SMS may be intercepted if a SIM is replaced. Enable two-factor authentication for additional protection.'
            )}
          </p>
        </div>
      </Dialog>
      {security.showVerification && (
        <SecureVerificationDialog {...security.verificationDialogProps} />
      )}
    </li>
  )
}

export function PhoneCodeFields({
  id,
  label,
  phone,
  code,
  setPhone,
  setCode,
  sms,
  busy,
}: {
  id: string
  label: string
  phone: string
  code: string
  setPhone: (value: string) => void
  setCode: (value: string) => void
  sms: ReturnType<typeof useCode>
  busy: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <Input
        type='tel'
        id={id}
        inputMode='tel'
        autoComplete='tel-national'
        maxLength={20}
        placeholder={t('Enter mobile number')}
        value={phone}
        disabled={sms.sending || busy}
        onChange={(e) => {
          setPhone(normalizeCNMobile(e.target.value) || e.target.value)
          setCode('')
          sms.setError('')
        }}
      />
      <Label htmlFor={`${id}-code`}>{t('SMS verification code')}</Label>
      <div className='flex items-center gap-2'>
        <Input
          id={`${id}-code`}
          disabled={busy || sms.sending}
          inputMode='numeric'
          autoComplete='one-time-code'
          maxLength={6}
          placeholder={t('Enter SMS code')}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replaceAll(/\D/g, ''))
            sms.setError('')
          }}
        />
        <Button
          type='button'
          variant='outline'
          onClick={async () => {
            if (await sms.send()) setCode('')
          }}
          disabled={
            busy || sms.sending || !!sms.remaining || !normalizeCNMobile(phone)
          }
        >
          {sms.remaining
            ? t('Resend in {{count}}s', { count: sms.remaining })
            : t('Send code')}
        </Button>
      </div>
      {sms.turnstile.isTurnstileEnabled && !sms.remaining && (
        <Turnstile
          key={sms.turnstile.turnstileWidgetKey}
          {...sms.turnstile.turnstileProps}
        />
      )}
      {sms.error ? (
        <p className='text-destructive text-sm' role='alert'>
          {sms.error}
        </p>
      ) : (
        sms.notice && (
          <p className='text-muted-foreground text-xs' role='status'>
            {sms.notice}
          </p>
        )
      )}
    </>
  )
}
