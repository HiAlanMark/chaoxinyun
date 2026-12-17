import { afterEach, beforeEach, expect, it } from 'vitest'

import { calculatePresetPricing } from '@/features/wallet/lib/format'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import {
  formatQuota,
  formatLogQuota,
  parseQuotaFromDollars,
} from '@/lib/format'
import { mapStatusDataToConfig } from '@/lib/status-query'

import { useSystemConfigStore, yuanCurrency } from '../system-config-store'

const initial = useSystemConfigStore.getState()
beforeEach(() =>
  useSystemConfigStore
    .getState()
    .setConfig({ settlementCurrency: 'CNY', currency: yuanCurrency() })
)
afterEach(() => useSystemConfigStore.setState(initial, true))
it('keeps yuan amounts consistent from the first render through a legacy status refresh', () => {
  expect(parseQuotaFromDollars(7.3)).toBe(500000)
  expect(formatQuota(500000)).toContain('¥7.3')
  useSystemConfigStore.getState().setConfig(
    mapStatusDataToConfig({
      quota_display_type: 'USD',
      usd_exchange_rate: 7.3,
    })
  )
  expect(formatBillingCurrencyFromUSD(1)).toContain('¥7.3')
  expect(useSystemConfigStore.getState().config.currency.quotaDisplayType).toBe(
    'CNY'
  )
})
it('never applies a second exchange rate to a yuan top-up or a preset discount', () => {
  expect(calculatePresetPricing(100, 7.3, 0.9, 7.3)).toMatchObject({
    displayValue: 100,
    actualPrice: 90,
    savedAmount: 10,
  })
  expect(
    mapStatusDataToConfig({
      settlement_currency: 'CNY',
      quota_display_type: 'USD',
      usd_exchange_rate: 0,
    }).currency
  ).toMatchObject({ quotaDisplayType: 'CNY', usdExchangeRate: 7.3 })
})

it('preserves tiny yuan amounts in the log and its CSV totals', () => {
  expect(formatLogQuota(754200)).toBe('¥11.01132')
  expect(formatLogQuota(1)).toBe('¥0.0000146')
})
