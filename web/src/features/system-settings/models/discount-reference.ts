import type { TFunction } from 'i18next'

export type DiscountHintInfo = {
  badgeText: string
  warningText?: string
  level: 'normal' | 'discounted' | 'warning'
}

export const QUICK_DISCOUNT_PRESETS = [
  { pct: 100, labelKey: 'Full price (100%)' },
  { pct: 90, labelKey: '10% off (90%)' },
  { pct: 85, labelKey: '15% off (85%)' },
  { pct: 80, labelKey: '20% off (80%)' },
  { pct: 70, labelKey: '30% off (70%)' },
  { pct: 60, labelKey: '40% off (60%)' },
  { pct: 50, labelKey: '50% off (50%)' },
] as const

const fmtShort = (n: number) => Number(n.toFixed(4)).toString()

/**
 * Translates a percentage (0..100+) into an unmistakable business label
 * and flags likely clerk typos (e.g. typing 8 or 0.8 instead of 80 for 20% off).
 */
export function describeDiscountPercent(
  pct: number | undefined,
  t: TFunction
): DiscountHintInfo | null {
  if (pct === undefined || !Number.isFinite(pct) || pct < 0) return null

  if (pct === 100) {
    return {
      badgeText: t('Full price'),
      level: 'normal',
    }
  }

  if (pct > 100) {
    return {
      badgeText: `${fmtShort(pct)}%`,
      level: 'normal',
    }
  }

  if (pct === 0) {
    return {
      badgeText: t('Free of charge'),
      warningText: t('Free (0 CNY) — confirm this is intentional'),
      level: 'warning',
    }
  }

  const zhe = fmtShort(pct / 10)
  const badgeText = t('{{zhe}} zhe', { zhe })

  if (pct < 20) {
    return {
      badgeText,
      warningText: t(
        'Under 20% ({{zhe}} zhe)! Enter 80 for 20% off (8 zhe), not 8 or 0.8.',
        { zhe }
      ),
      level: 'warning',
    }
  }

  return {
    badgeText,
    level: 'discounted',
  }
}
