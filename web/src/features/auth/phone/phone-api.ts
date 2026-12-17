import { api } from '@/lib/api'
import { authRequestOptions } from '@/lib/secure-verification'

import {
  clearPasswordEncryptionCache,
  encryptPassword,
} from '../lib/password-encryption'
import { getAffiliateCode } from '../lib/storage'
import type { ApiResponse, LoginResponse } from '../types'

export type AuthMode = 'password' | 'login' | 'register'
export type PhoneFields = { phone: string; password: string; code: string }
export type CodeChallenge = {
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
  intent: 'login' | 'register' | 'bind',
  verification: string,
  agreed = false
) {
  const path = intent === 'bind' ? 'bind/send' : 'send'
  const { data } = await api.post<ApiResponse<CodeChallenge>>(
    `/api/user/phone/${path}`,
    {
      phone,
      intent,
      ...(intent === 'bind' ? {} : { agreed, cap_token: verification }),
    },
    {
      ...authRequestOptions,
      skipAuthRefresh: intent !== 'bind',
      params:
        intent === 'bind' && verification
          ? { turnstile: verification }
          : undefined,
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
