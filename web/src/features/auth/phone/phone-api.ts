import type { AccountSecurityResult } from '@/features/profile/types'
import { api } from '@/lib/api'
import { authRequestOptions, authResult } from '@/lib/secure-verification'

import {
  clearPasswordEncryptionCache,
  encryptPassword,
} from '../lib/password-encryption'
import { getAffiliateCode } from '../lib/storage'
import type { ApiResponse, LoginResponse } from '../types'

export type AuthMode = 'password' | 'login' | 'register'
export type PhoneFields = { phone: string; password: string; code: string }
export type PhoneCodeIntent = 'login' | 'register' | 'bind' | 'password_change'
export type CodeChallenge = {
  requires_security_proof?: boolean
  password_encryption_enabled?: boolean
  flow_token: string
  expires_in: number
  retry_after: number
}
export function normalizeCNMobile(value: string) {
  const digits = value
    .trim()
    .replaceAll(/[\s()-]/g, '')
    .replace(/^\+86/, '')
  return /^1[3-9]\d{9}$/.test(digits) ? digits : ''
}

export async function sendPhoneCode(
  phone: string,
  intent: PhoneCodeIntent,
  verification: string,
  agreed = false
) {
  const authenticated = intent === 'bind' || intent === 'password_change'
  const path = {
    bind: 'bind/send',
    password_change: 'password/send',
    login: 'send',
    register: 'send',
  }[intent]
  const { data } = await api.post<ApiResponse<CodeChallenge>>(
    `/api/user/phone/${path}`,
    {
      phone,
      intent,
      ...(authenticated ? {} : { agreed, cap_token: verification }),
    },
    {
      ...authRequestOptions,
      skipAuthRefresh: !authenticated,
      params:
        authenticated && verification ? { turnstile: verification } : undefined,
    }
  )
  return data
}

export async function phoneAccess(
  mode: AuthMode,
  fields: PhoneFields,
  flowToken: string,
  encrypted: boolean,
  agreed: boolean,
  capToken: string
) {
  const requiresPassword = mode !== 'login'
  try {
    let credential = {}
    if (requiresPassword) {
      credential = encrypted
        ? await encryptPassword(fields.password)
        : { password: fields.password }
    }
    const { data } = await api.post<LoginResponse>(
      `/api/user/phone/${mode}`,
      {
        phone: normalizeCNMobile(fields.phone),
        ...credential,
        agreed,
        ...(mode === 'password'
          ? { cap_token: capToken }
          : { flow_token: flowToken, code: fields.code }),
        ...(mode === 'register' ? { aff_code: getAffiliateCode() } : {}),
      },
      {
        ...authRequestOptions,
        skipAuthRefresh: true,
      }
    )
    if (requiresPassword && encrypted && !data.success) {
      clearPasswordEncryptionCache()
    }
    return data
  } catch (error) {
    if (requiresPassword && encrypted) clearPasswordEncryptionCache()
    throw error
  }
}

export async function changePasswordByPhone(
  fields: PhoneFields,
  flowToken: string,
  encrypted: boolean,
  proof: string | undefined,
  signal: AbortSignal
) {
  try {
    const credential = encrypted
      ? await encryptPassword(fields.password)
      : { password: fields.password }
    signal.throwIfAborted()
    return await authResult<AccountSecurityResult & { has_password: boolean }>(
      api.post(
        '/api/user/phone/password/change',
        {
          phone: normalizeCNMobile(fields.phone),
          code: fields.code,
          flow_token: flowToken,
          ...credential,
        },
        {
          ...authRequestOptions,
          ...(proof ? { headers: { 'X-Security-Proof': proof } } : {}),
          singleUseAuthorization: true,
          acceptAuthRotation: true,
          signal,
        }
      )
    )
  } catch (error) {
    if (encrypted) clearPasswordEncryptionCache()
    throw error
  }
}
