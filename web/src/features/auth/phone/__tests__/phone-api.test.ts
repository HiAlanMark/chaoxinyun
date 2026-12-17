import { beforeEach, describe, expect, it, vi } from 'vitest'

import { normalizeCNMobile, phoneAccess, sendPhoneCode } from '../phone-api'

const { post, encryptPassword, clearEncryption } = vi.hoisted(() => ({
  post: vi.fn(),
  encryptPassword: vi.fn(),
  clearEncryption: vi.fn(),
}))

vi.mock('@/lib/api', () => ({ api: { post } }))
vi.mock('@/lib/secure-verification', () => ({
  authRequestOptions: { disableRetry: true },
}))
vi.mock('../../lib/storage', () => ({ getAffiliateCode: () => 'invite' }))
vi.mock('../../lib/password-encryption', () => ({
  encryptPassword,
  clearPasswordEncryptionCache: clearEncryption,
}))

const fields = {
  phone: '+86 139-0000-0123',
  password: 'only-for-this-test',
  code: '001234',
}
const mobile = '13900000123'
beforeEach(() => {
  vi.clearAllMocks()
  post.mockResolvedValue({ data: { success: true } })
  encryptPassword.mockResolvedValue({
    password_encrypted: 'ciphertext',
    encryption_key_id: 'key',
  })
})

describe('Mainland China phone numbers', () => {
  it.each([mobile, fields.phone, '(+86) 139 0000 0123'])(
    'normalizes %s',
    (value) => {
      expect(normalizeCNMobile(value)).toBe(mobile)
    }
  )
  it.each([
    '',
    '123',
    '10000000000',
    '139000001234',
    '+44 13900000123',
    'x13900000123',
  ])('rejects %s', (value) => {
    expect(normalizeCNMobile(value)).toBe('')
  })
})

describe('Phone access requests', () => {
  it('only submits the password in password mode', async () => {
    await phoneAccess('password', fields, 'unrelated', false, false, 'captcha')
    expect(post).toHaveBeenCalledWith(
      '/api/user/phone/password',
      {
        phone: mobile,
        password: fields.password,
        agreed: false,
        cap_token: 'captcha',
      },
      expect.objectContaining({
        skipAuthRefresh: true,
      })
    )
    expect(post.mock.calls[0][2].params).toBeUndefined()
  })
  it('keeps leading zeroes and excludes passwords from the SMS sign-in request', async () => {
    await phoneAccess('login', fields, 'flow', true, true, 'old')
    expect(post).toHaveBeenCalledWith(
      '/api/user/phone/login',
      { phone: mobile, flow_token: 'flow', code: '001234', agreed: true },
      expect.objectContaining({ skipAuthRefresh: true })
    )
    expect(encryptPassword).not.toHaveBeenCalled()
  })
  it('registers with a verified phone, encrypted password and invitation', async () => {
    await phoneAccess('register', fields, 'flow', true, true, '')
    expect(post).toHaveBeenCalledWith(
      '/api/user/phone/register',
      {
        phone: mobile,
        flow_token: 'flow',
        code: '001234',
        agreed: true,
        aff_code: 'invite',
        password_encrypted: 'ciphertext',
        encryption_key_id: 'key',
      },
      expect.any(Object)
    )
  })
  it('does not fall back to a plaintext request after encryption fails', async () => {
    encryptPassword.mockRejectedValueOnce(new Error('encryption unavailable'))
    await expect(
      phoneAccess('password', fields, 'flow', true, false, '')
    ).rejects.toThrow('encryption unavailable')
    expect(post).not.toHaveBeenCalled()
    expect(clearEncryption).toHaveBeenCalledOnce()
  })
  it('separates authenticated binding from anonymous verification', async () => {
    await sendPhoneCode(mobile, 'bind', 'ticket')
    expect(post).toHaveBeenCalledWith(
      '/api/user/phone/bind/send',
      { phone: mobile, intent: 'bind' },
      expect.objectContaining({
        skipAuthRefresh: false,
        params: { turnstile: 'ticket' },
      })
    )
    await sendPhoneCode(mobile, 'register', 'proof', true)
    expect(post).toHaveBeenCalledWith(
      '/api/user/phone/send',
      { phone: mobile, intent: 'register', agreed: true, cap_token: 'proof' },
      expect.objectContaining({ skipAuthRefresh: true })
    )
  })
})
