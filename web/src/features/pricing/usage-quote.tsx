import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useSystemConfigStore } from '@/stores/system-config-store'

import { useBillingTime } from './hooks/use-billing-time'
import {
  getDynamicPricingSummary,
  getDynamicPriceUnitLabelKey,
} from './lib/dynamic-price'
import { viewerRatio, type DisplayOptions } from './lib/estimate'
import { taskPriceLabel, taskUsageUnitLabel } from './lib/task-price-display'
import type { PricingModel } from './types'

// Both the library and price list use the same evaluated tiers as the detail
// view. Never substitute the least expensive group, or display an expression.
export function UsageQuote({
  model,
  options,
  fallback,
}: {
  model: PricingModel
  options: DisplayOptions
  fallback: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const currency = useSystemConfigStore((s) => s.config.currency)
  const time = useBillingTime(model.billing_expr)
  const ratio = viewerRatio(model, options.group)
  const quote = useMemo(() => {
    if (ratio === null || !currency) return null
    return getDynamicPricingSummary(model, {
      tokenUnit: options.unit,
      showTokenRanges: true,
      scaleTaskTokens: true,
      groupRatioMultiplier: ratio,
      showRechargePrice: options.recharge,
      priceRate: options.rate,
      usdExchangeRate: options.exchange,
      now: time === undefined ? undefined : new Date(time),
    })
  }, [
    model,
    ratio,
    currency,
    time,
    options.unit,
    options.recharge,
    options.rate,
    options.exchange,
  ])
  if (
    !quote?.primaryEntries.length ||
    quote.isSpecialExpression ||
    quote.hasRequestRules ||
    quote.isMixedBilling
  ) {
    return fallback
  }
  const rows = quote.primaryEntries.slice(0, 2)
  return (
    <span className='cx-usage-quote'>
      {rows.map((row) => {
        const key =
          row.unit === 'token' ? null : getDynamicPriceUnitLabelKey(row)
        const unit = taskUsageUnitLabel(
          row,
          i18n.language,
          key ? t(key) : t('{{unit}} tokens', { unit: `1${options.unit}` })
        )
        const label =
          row.labelKind === 'schema'
            ? taskPriceLabel(row.description, row.shortLabel, i18n.language)
            : t(row.shortLabel)
        return (
          <span key={row.key}>
            {rows.length > 1 && <span>{label} </span>}
            <b>{row.formattedRange ?? row.formatted}</b> / {unit}
          </span>
        )
      })}
    </span>
  )
}
