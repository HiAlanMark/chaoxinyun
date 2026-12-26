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
import { describe, expect, it } from 'vitest'

import { viewerRatio } from '../../lib/estimate'
import type { ChannelOffer, PricingData, PricingModel } from '../../types'
import { channelModel, readPricing } from '../use-pricing-data'

describe('pricing responses used by public and console pages', () => {
  it('treats an empty server slice as an empty catalog', () => {
    expect(
      readPricing({
        success: true,
        data: null,
        vendors: null,
      } as unknown as PricingData)
    ).toMatchObject({ data: [], vendors: [] })
  })

  it('preserves usable model, vendor and billing data', () => {
    const result = {
      success: true,
      data: [
        {
          model_name: 'example',
          vendor_id: 9,
          supported_endpoint_types: ['openai'],
        },
      ],
      vendors: [{ id: 9, name: 'Example' }],
      group_ratio: { default: 1 },
    } as unknown as PricingData
    expect(readPricing(result)).toEqual(result)
  })

  it.each([
    { data: { items: [] } },
    { data: [null] },
    { data: [{ model_name: 42 }] },
    { data: [{ model_name: 'example', supported_endpoint_types: {} }] },
    { vendors: [null] },
    { vendors: { items: [] } },
    { data: '<html>' },
  ])('returns a query error for a malformed catalog %#', (value) => {
    expect(() =>
      readPricing({ success: true, ...value } as unknown as PricingData)
    ).toThrow('Invalid pricing response')
  })

  it('ensures channelModel enables the viewer group when an offer falls back from default group routing', () => {
    const model: PricingModel = {
      id: 1,
      key: 'deepseek-v3',
      model_name: 'deepseek-v3',
      vendor_name: 'DeepSeek',
      quota_type: 0,
      model_ratio: 1,
      completion_ratio: 4,
      enable_groups: ['default', 'vip'],
    }
    const offer: ChannelOffer = {
      channel_id: 2,
      label: '阿里百炼 · 精品通道',
      source: 'channel',
      configured: true,
      ratio: 0.8,
      price: {
        id: 1,
        model_name: 'deepseek-v3',
        quota_type: 0,
        model_ratio: 1,
        completion_ratio: 4,
        enable_groups: ['default'],
      },
    }
    const resolved = channelModel(model, offer, 'vip')
    expect(resolved.enable_groups).toEqual(['default', 'vip'])
    expect(viewerRatio(resolved, 'vip')).toBe(0.8)
  })
})
