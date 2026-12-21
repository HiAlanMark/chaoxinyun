/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { PaymentFixture } from './payment-fixture'

function renderLocked() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <PaymentFixture confirmed={false} />
    </QueryClientProvider>
  )
  return userEvent.setup()
}

afterEach(() => vi.restoreAllMocks())

describe('payment compliance', () => {
  it('keeps the settings save action unavailable while confirmation is pending', () => {
    renderLocked()
    expect(
      screen.getByRole('button', { name: 'Confirm compliance' })
    ).toBeEnabled()
    expect(
      screen.queryByRole('button', { name: 'Save all settings' })
    ).toBeNull()
  })

  it('accepts the complete visible statement in one labelled field and submits only on explicit confirmation', async () => {
    const request = vi.spyOn(api, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          confirmed: true,
          terms_version: 'v1',
          confirmed_by: 1,
          confirmed_at: 22,
        },
      },
    })
    const user = renderLocked()
    await user.click(screen.getByRole('button', { name: 'Confirm compliance' }))
    const dialog = await screen.findByRole('alertdialog')
    const withinDialog = within(dialog)
    expect(withinDialog.getAllByRole('textbox')).toHaveLength(1)
    expect(withinDialog.getAllByRole('listitem')).toHaveLength(6)
    const input = withinDialog.getByRole('textbox', {
      name: /confirmation statement/i,
    })
    const button = withinDialog.getByRole('button', {
      name: 'Confirm and enable',
    })
    const sample =
      withinDialog.getByText(/^I have read and understood/).textContent ?? ''
    expect(button).toBeDisabled()
    await user.click(input)
    await user.paste(sample)
    expect(button).toBeEnabled()
    expect(request).not.toHaveBeenCalled()
    await user.click(button)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(request).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith('/api/option/payment_compliance', {
      confirmed: true,
    })
  })

  it('shows the first difference, clears the draft on cancel and preserves input when the server rejects the request', async () => {
    const request = vi
      .spyOn(api, 'post')
      .mockResolvedValue({ data: { success: false, message: 'Rejected' } })
    const user = renderLocked()
    const open = screen.getByRole('button', { name: 'Confirm compliance' })
    await user.click(open)
    const getDialog = () => within(screen.getByRole('alertdialog'))
    const input = getDialog().getByRole('textbox')
    const sample =
      getDialog().getByText(/^I have read and understood/).textContent ?? ''
    fireEvent.change(input, {
      target: { value: sample.replace('read', 'bead') },
    })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(
      getDialog().getByRole('button', { name: 'Confirm and enable' })
    ).toBeDisabled()
    expect(getDialog().getByRole('status')).toHaveTextContent(/character/i)
    await user.click(getDialog().getByRole('button', { name: 'Cancel' }))
    expect(request).not.toHaveBeenCalled()
    await user.click(open)
    const next = getDialog().getByRole('textbox')
    expect(next).toHaveValue('')
    fireEvent.change(next, { target: { value: sample } })
    await user.click(
      getDialog().getByRole('button', { name: 'Confirm and enable' })
    )
    await waitFor(() => expect(request).toHaveBeenCalledOnce())
    expect(next).toHaveValue(sample)
    expect(
      getDialog().getByRole('button', { name: 'Confirm and enable' })
    ).toBeEnabled()
  })
})
