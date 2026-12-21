import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AccessPage } from '../access-page'
import { PhoneForm } from '../phone-form'

const { solve, send, access, handleLoginResult, status } = vi.hoisted(() => ({
  solve: vi.fn(),
  send: vi.fn(),
  access: vi.fn(),
  handleLoginResult: vi.fn(),
  status: { phone_sms_enabled: true, password_login_enabled: true },
}))

vi.mock('@/hooks/use-status', () => ({ useStatus: () => ({ status }) }))
vi.mock('../cap-client', () => ({ solvePhoneCap: solve }))
vi.mock('../../hooks/use-auth-redirect', () => ({
  useAuthRedirect: () => ({ handleLoginResult }),
}))
vi.mock('../phone-api', async (original) => ({
  ...(await original<typeof import('../phone-api')>()),
  phoneAccess: access,
  sendPhoneCode: send,
}))

const mobile = '13900000123'
const button = (name: string) => screen.getByRole('button', { name })
const phone = () => screen.getByLabelText('Mobile number')
const passed = 'Security check passed'
const verify = 'Click to verify'

beforeEach(() => {
  vi.resetAllMocks()
  status.phone_sms_enabled = true
  solve.mockResolvedValue('single-use')
  send.mockResolvedValue({
    success: true,
    data: { flow_token: 'issued-sms-flow', expires_in: 300, retry_after: 60 },
  })
  access.mockResolvedValue({ success: true, data: { id: 1 } })
  handleLoginResult.mockResolvedValue(false)
})

describe('Phone authentication with Cap', () => {
  it('requires a new grant for each password attempt including retries', async () => {
    const user = userEvent.setup()
    render(<PhoneForm registering={false} />)
    await user.type(phone(), mobile)
    await user.type(screen.getByLabelText('Password'), 'test-password')
    await user.click(button('Sign in'))
    expect(access).not.toHaveBeenCalled()
    const required = button('Please complete the security check to continue.')
    expect(required).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(button(passed)).toHaveAttribute('aria-disabled', 'true')
    expect(solve.mock.calls[0][0]).toBe('password')
    access.mockResolvedValueOnce({ success: false, message: 'Denied' })
    await user.click(button('Sign in'))
    expect(access).toHaveBeenCalledWith(
      'password',
      expect.objectContaining({ phone: mobile }),
      '',
      false,
      false,
      'single-use'
    )
    expect(button(verify)).toBeVisible()
    await user.click(button('Sign in'))
    expect(access).toHaveBeenCalledOnce()
  })

  it.each(['login', 'register'] as const)(
    'protects SMS dispatch for %s and reuses only its signed flow',
    async (mode) => {
      const user = userEvent.setup()
      render(<PhoneForm registering={mode === 'register'} />)
      if (mode === 'login') await user.click(button('SMS sign-in'))
      await user.type(phone(), mobile)
      await user.click(button('Get code'))
      expect(send).not.toHaveBeenCalled()
      await user.click(
        button('Please complete the security check to continue.')
      )
      expect(solve.mock.calls[0][0]).toBe(mode)
      await user.click(button('Get code'))
      expect(send).toHaveBeenCalledWith(mobile, mode, 'single-use', false)
      expect(button(passed)).toBeVisible()
      await user.type(screen.getByLabelText('SMS verification code'), '001234')
      if (mode === 'register') {
        await user.type(screen.getByLabelText('Set password'), 'test-password')
      }
      await user.click(
        button(
          mode === 'login' ? 'Sign in with one tap' : 'Register and sign in'
        )
      )
      await waitFor(() => expect(handleLoginResult).toHaveBeenCalledOnce())
      expect(access).toHaveBeenCalledWith(
        mode,
        expect.objectContaining({ phone: mobile, code: '001234' }),
        'issued-sms-flow',
        false,
        false,
        ''
      )
      expect(solve).toHaveBeenCalledOnce()
    }
  )

  it('keeps initial entry usable but resets if the number or method changes', async () => {
    const user = userEvent.setup()
    render(<PhoneForm registering={false} />)
    await user.click(button(verify))
    await user.type(phone(), mobile)
    expect(button(passed)).toBeVisible()
    await user.clear(phone())
    expect(button(verify)).toBeVisible()
    await user.click(button(verify))
    await user.click(button('SMS sign-in'))
    expect(button(verify)).toBeVisible()
  })

  it('cancels a pending challenge on tab changes and ignores stale results', async () => {
    const user = userEvent.setup()
    let finish!: (value: string) => void
    solve.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finish = resolve
      })
    )
    render(<PhoneForm registering={false} />)
    await user.click(button(verify))
    expect(button('Verifying…')).toHaveAttribute('aria-busy', 'true')
    await user.click(button('SMS sign-in'))
    expect(solve.mock.calls[0][1].aborted).toBe(true)
    await act(async () => finish('stale'))
    expect(button(verify)).toBeVisible()
  })

  it('offers a retry when Cap fails and keeps SMS disabled without a provider', async () => {
    const user = userEvent.setup()
    status.phone_sms_enabled = false
    solve.mockRejectedValueOnce(new Error('offline'))
    render(<PhoneForm registering />)
    await user.click(button(verify))
    await user.click(button('Verification failed. Click to retry.'))
    expect(button(passed)).toBeVisible()
    expect(button('Get code')).toBeDisabled()
    expect(button('Register and sign in')).toBeDisabled()
    expect(send).not.toHaveBeenCalled()
  })
})

const art = vi.hoisted(() => ({ resolvedTheme: 'dark' }))
vi.mock('@/context/theme-provider', () => ({ useTheme: () => art }))
vi.mock('@/features/chaoxinyun/navigation', () => ({
  CompanyFiling: () => null,
  Navigation: () => null,
}))
vi.mock('@/hooks/use-system-config', () => ({
  useSystemConfig: () => ({ systemName: '超信云' }),
}))
it('uses separate art in dark mode without remounting the active phone form', () => {
  const { container, rerender } = render(<AccessPage />)
  const field = phone()
  expect(container.querySelector('aside img')).toHaveAttribute(
    'src',
    '/cxy/brand-access-night.webp'
  )
  art.resolvedTheme = 'light'
  rerender(<AccessPage />)
  expect(phone()).toBe(field)
  expect(container.querySelector('aside img')).toHaveAttribute(
    'src',
    '/cxy/brand-access.webp'
  )
  art.resolvedTheme = 'dark'
  rerender(<AccessPage registering />)
  expect(container.querySelector('aside img')).toHaveAttribute(
    'src',
    '/cxy/brand-access-night.webp'
  )
})
