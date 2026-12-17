import { Check, LoaderCircle, RotateCw, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import type { usePhoneCap } from './use-phone-cap'

type PhoneCapProps = {
  cap: ReturnType<typeof usePhoneCap>
  busy: boolean
  codeSent: boolean
  canResend: boolean
  onStart: () => void
}

export function PhoneCap({
  cap,
  busy,
  codeSent,
  canResend,
  onStart,
}: PhoneCapProps) {
  const { t } = useTranslation()
  const status = codeSent && !canResend ? 'verified' : cap.state
  const pending = status === 'pending'
  const verified = status === 'verified'
  const retry = status === 'failed' || status === 'expired'
  const labels = {
    idle: codeSent
      ? t('Verify again to resend the code')
      : t('Click to verify'),
    required: t('Please complete the security check to continue.'),
    pending: t('Verifying…'),
    verified: t('Security check passed'),
    expired: t('Verification expired. Click to retry.'),
    failed: t('Verification failed. Click to retry.'),
  }
  const locked = busy || pending || verified
  return (
    <Button
      ref={cap.button}
      type='button'
      variant='ghost'
      className='cx-phone-cap'
      data-state={status}
      aria-busy={pending}
      aria-disabled={locked}
      onClick={() => {
        if (locked) return
        onStart()
        void cap.start()
      }}
    >
      <span className='cx-cap-box' aria-hidden='true'>
        {pending && (
          <LoaderCircle className='size-5 animate-spin motion-reduce:animate-none' />
        )}
        {verified && <Check className='size-4' strokeWidth={3} />}
        {retry && <RotateCw className='size-4' />}
      </span>
      <span className='cx-cap-message' aria-live='polite'>
        {labels[status]}
      </span>
      <span className='cx-cap-sign' aria-hidden='true'>
        <ShieldCheck className='size-[17px]' />
        Cap
      </span>
      {pending && (
        <span
          aria-hidden='true'
          className='cx-cap-progress'
          style={{ width: `${Math.min(100, Math.max(0, cap.progress))}%` }}
        />
      )}
    </Button>
  )
}
