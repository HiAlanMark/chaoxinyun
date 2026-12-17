import { formatBillingCurrencyFromUSD } from '@/lib/currency'

import type { PricingModel, TokenUnit } from '../types'
import { getDisplayGroupRatio } from './model-helpers'
import { calculateTokenPrice, stripTrailingZeros } from './price'

export type DisplayOptions = {
  group: string
  unit: TokenUnit
  recharge: boolean
  rate: number
  exchange: number
}
export type Counts = { input: number; output: number; requests: number }
export function billingKind(m: PricingModel) {
  if (
    m.billing_expr ||
    m.billing_mode === 'tiered_expr' ||
    m.billing_plugin_variants?.length ||
    m.billing_usage_schema ||
    m.quota_type > 1
  ) {
    return 'variable'
  }
  if (m.quota_type === 1) return 'request'
  return m.quota_type === 0 ? 'token' : 'variable'
}
function valid(v: number | undefined | null): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
}
export function getRates(m: PricingModel, options: DisplayOptions) {
  const mode = billingKind(m)
  const ratio = getDisplayGroupRatio(m, options.group)
  if (!valid(ratio)) return null
  if (
    options.recharge &&
    (!valid(options.rate) || !valid(options.exchange) || options.exchange === 0)
  ) {
    return null
  }
  const scale = options.recharge ? options.rate / options.exchange : 1
  if (mode === 'request' && valid(m.model_price)) {
    return { mode, perRequest: m.model_price * ratio * scale }
  }
  if (mode === 'token' && valid(m.model_ratio) && valid(m.completion_ratio)) {
    return {
      mode,
      input: calculateTokenPrice(m, 'input', ratio) * scale,
      output: calculateTokenPrice(m, 'output', ratio) * scale,
    }
  }
  return null
}
export function estimate(
  m: PricingModel,
  options: DisplayOptions,
  counts: Counts
) {
  const rates = getRates(m, options)
  if (!rates) return null
  if (rates.perRequest !== undefined) {
    if (!valid(counts.requests) || !Number.isSafeInteger(counts.requests)) {
      return null
    }
    return rates.perRequest * counts.requests
  }
  if (
    ![counts.input, counts.output].every(
      (x) => valid(x) && Number.isSafeInteger(x)
    )
  ) {
    return null
  }
  return (rates.input * counts.input + rates.output * counts.output) / 1_000_000
}
export function displayAmount(amount: number | null | undefined) {
  if (!valid(amount)) return '—'
  return stripTrailingZeros(
    formatBillingCurrencyFromUSD(amount, {
      digitsLarge: 6,
      digitsSmall: 10,
      abbreviate: false,
    })
  )
}
