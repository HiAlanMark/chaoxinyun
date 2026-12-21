import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useTurnstile } from '../hooks/use-turnstile'
import { normalizeCNMobile, sendPhoneCode } from './phone-api'

type Challenge = {
  phone: string
  intent: string
  token: string
  expires: number
}
export function useCode(
  phoneValue: string,
  intent: 'register' | 'login' | 'bind'
) {
  const { t } = useTranslation()
  const phone = normalizeCNMobile(phoneValue)
  const [challenge, setChallenge] = useState<Challenge | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const [time, setTime] = useState(Date.now)
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState({ intent, phoneValue, error: '' })
  const error =
    feedback.intent === intent && feedback.phoneValue === phoneValue
      ? feedback.error
      : ''
  const setError = (error: string) => setFeedback({ intent, phoneValue, error })
  const sendingRef = useRef(false)
  const turnstile = useTurnstile()
  const remaining = Math.max(0, Math.ceil((cooldown - time) / 1000))
  const matches =
    !!phone && challenge?.phone === phone && challenge.intent === intent
  const token = matches && challenge.expires > time ? challenge.token : ''
  useEffect(() => {
    if (!remaining && !token) return
    const id = window.setInterval(() => setTime(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [cooldown, remaining, token])

  async function send(agreed = false, capToken = ''): Promise<boolean> {
    if (sendingRef.current || remaining > 0) return false
    if (!phone) {
      setError(t('Enter an 11-digit mainland China mobile number.'))
      return false
    }
    const verification =
      intent === 'bind' ? turnstile.consumeTurnstileToken() : capToken
    if (verification === null) return false
    if (intent !== 'bind' && !verification) {
      setError(t('Please complete the security check to continue.'))
      return false
    }
    sendingRef.current = true
    setSending(true)
    setError('')
    try {
      const res = await sendPhoneCode(phone, intent, verification, agreed)
      if (!res.success || !res.data?.flow_token) {
        setError(
          res.message ||
            t('Could not send the verification code. Please try again.')
        )
        return false
      }
      const now = Date.now()
      setTime(now)
      setCooldown(now + res.data.retry_after * 1000)
      setChallenge({
        phone,
        intent,
        token: res.data.flow_token,
        expires: now + res.data.expires_in * 1000,
      })
      return true
    } catch {
      setError(t('Could not send the verification code. Please try again.'))
      return false
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }
  return {
    send,
    token,
    remaining,
    sending,
    notice: matches && token ? t('Code sent. Valid for 5 minutes.') : '',
    error,
    setError,
    expired: matches && !token,
    turnstile,
  }
}
