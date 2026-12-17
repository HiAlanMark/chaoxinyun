import { useCallback, useEffect, useRef, useState } from 'react'

import { solvePhoneCap } from './cap-client'
import type { AuthMode } from './phone-api'

export type CapState =
  | 'idle'
  | 'pending'
  | 'verified'
  | 'required'
  | 'expired'
  | 'failed'

// Leave transport headroom before the server's two-minute grant expires.
// Neither the proof nor the SMS transaction is saved in browser storage.
const grantLifetime = 115_000

export function usePhoneCap(mode: AuthMode, phone: string) {
  const [state, setState] = useState<CapState>('idle')
  const [progress, setProgress] = useState(0)
  const pending = useRef<AbortController | null>(null)
  const grant = useRef<{ token: string; until: number } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const button = useRef<HTMLButtonElement>(null)
  const previous = useRef({ mode, phone })

  const clear = useCallback(() => {
    pending.current?.abort()
    pending.current = null
    window.clearTimeout(timer.current)
    grant.current = null
  }, [])

  useEffect(() => clear, [clear])
  useEffect(() => {
    const source = previous.current
    previous.current = { mode, phone }
    // A visitor may verify before entering a number. Keep that initial proof,
    // but discard it when replacing a completed mobile number or changing mode.
    if (source.mode !== mode || (source.phone && source.phone !== phone)) {
      clear()
      setState('idle')
    }
  }, [mode, phone, clear])

  async function start() {
    if (pending.current || grant.current) return
    const request = new AbortController()
    pending.current = request
    setState('pending')
    setProgress(0)
    timer.current = window.setTimeout(() => {
      clear()
      setState('failed')
    }, 45_000)
    try {
      const token = await solvePhoneCap(mode, request.signal, setProgress)
      if (request.signal.aborted) return
      window.clearTimeout(timer.current)
      pending.current = null
      grant.current = { token, until: Date.now() + grantLifetime }
      setState('verified')
      timer.current = window.setTimeout(() => {
        grant.current = null
        setState('expired')
      }, grantLifetime)
    } catch {
      if (request.signal.aborted) return
      clear()
      setState('failed')
    }
  }

  function take() {
    if (pending.current) return ''
    const proof = grant.current
    clear()
    if (!proof || proof.until <= Date.now()) {
      setState(proof ? 'expired' : 'required')
      button.current?.focus()
      return ''
    }
    return proof.token
  }

  function finish() {
    setState('idle')
  }

  return { state, progress, start, take, finish, button }
}
