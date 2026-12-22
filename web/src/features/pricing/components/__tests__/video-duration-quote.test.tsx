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
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { VideoDurationQuote } from '../video-duration-quote'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (s: string) => s }),
}))
const model = {
  model_name: 'happywan-prime',
  billing_expr:
    'u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08)',
  billing_usage_schema: {
    resolution: { enum: ['720P', '1080P'] },
    input_seconds: { type: 'number', unit: 'second' },
    seconds: { type: 'number', unit: 'second' },
  },
} as const
const view = (resolution = '720P', ratio = 1) => (
  <VideoDurationQuote
    model={{
      ...model,
      billing_usage_schema: {
        ...model.billing_usage_schema,
        resolution: { enum: ['720P', '1080P'] },
      },
    }}
    resolution={resolution}
    options={{ tokenUnit: 'M', groupRatioMultiplier: ratio }}
  />
)
beforeEach(() => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 1,
    },
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
})
it('estimates input and output separately for the current resolution and group', () => {
  const { rerender } = render(view())
  const input = screen.getByLabelText(/Total input/)
  fireEvent.change(input, { target: { value: '3' } })
  expect(screen.getByText(/6[.]12/)).toBeInTheDocument()
  rerender(view('1080P'))
  expect(screen.getByText(/12[.]24/)).toBeInTheDocument()
  rerender(view('1080P', 0.5))
  expect(screen.getByText(/6[.]12/)).toBeInTheDocument()
  fireEvent.change(input, { target: { value: '45.1' } })
  expect(screen.getByText('—')).toBeInTheDocument()
  fireEvent.change(input, { target: { value: '2.5' } })
  expect(screen.getByText(/5[.]85/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText(/Output/), { target: { value: '1' } })
  expect(screen.getByText('—')).toBeInTheDocument()
})
it('reads browser metadata without uploading and clears a stale estimate after a read error', () => {
  const video = document.createElement('video')
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
    tag === 'video' ? video : create(tag)
  )
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  render(view())
  const pick = () =>
    fireEvent.change(screen.getByLabelText(/Read duration/), {
      target: { files: [new File(['local'], 'test.mp4')] },
    })
  pick()
  Object.defineProperties(video, {
    duration: { value: 2.5, configurable: true },
    videoWidth: { value: 720 },
  })
  fireEvent.loadedMetadata(video)
  expect(screen.getByLabelText(/Total input/)).toHaveValue(2.5)
  expect(screen.getByText(/5[.]85/)).toBeInTheDocument()
  expect(revoke).toHaveBeenCalledWith('blob:local')
  pick()
  Object.defineProperty(video, 'duration', { value: Number.NaN })
  fireEvent.error(video)
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(screen.getByText('—')).toBeInTheDocument()
})
it('hides the estimator for token billing', () => {
  const { container } = render(
    <VideoDurationQuote
      model={{ model_name: 'seedance-2-0' }}
      options={{ tokenUnit: 'M' }}
    />
  )
  expect(container).toBeEmptyDOMElement()
})
