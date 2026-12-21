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
import { ChartColumnIncreasing, Coins, Layers3, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudMetrics } from '@/features/cxy-console/metrics'
import { getUserQuotaDates } from '@/features/dashboard/api'
import {
  buildQueryParams,
  calculateDashboardStats,
  getDefaultDays,
} from '@/features/dashboard/lib'
import type {
  QuotaDataItem,
  DashboardFilters,
} from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { hasOperation } from '@/lib/admin-permissions'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { computeTimeRange } from '@/lib/time'
import { useAuthStore } from '@/stores/auth-store'

interface LogStatCardsProps {
  filters?: DashboardFilters
  onDataUpdate?: (
    data: QuotaDataItem[],
    loading: boolean,
    failed?: boolean
  ) => void
}

const MAX_INLINE_STAT_CHARS = 7

function formatStatNumber(value: number, locale: Intl.LocalesArgument) {
  const fullValue = formatNumber(value, locale)
  const displayValue =
    fullValue.length > MAX_INLINE_STAT_CHARS
      ? formatCompactNumber(value, locale)
      : fullValue

  return {
    displayValue,
    fullValue,
  }
}

export function LogStatCards(props: LogStatCardsProps) {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const isAdmin = hasOperation(user, 'usage')
  const [stats, setStats] = useState<ReturnType<
    typeof calculateDashboardStats
  > | null>(null)
  const [loading, setLoading] = useState(true)
  const [modelCount, setModelCount] = useState(0)
  const [error, setError] = useState(false)

  const [timeRangeMinutes, setTimeRangeMinutes] = useState(0)

  const { filters, onDataUpdate } = props

  useEffect(() => {
    const abortController = new AbortController()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)

    setError(false)
    onDataUpdate?.([], true)

    const timeRange = computeTimeRange(
      getDefaultDays(filters?.time_granularity),
      filters?.start_timestamp,
      filters?.end_timestamp
    )
    const timeDiff = (timeRange.end_timestamp - timeRange.start_timestamp) / 60
    setTimeRangeMinutes(timeDiff)

    void getUserQuotaDates(
      buildQueryParams(timeRange, filters),
      isAdmin,
      abortController.signal
    )
      .then((res) => {
        if (abortController.signal.aborted) return
        if (!res?.success) throw new Error('quota')
        const data = res.data || []
        setModelCount(
          new Set(data.map((item) => item.model_name).filter(Boolean)).size
        )
        setStats(calculateDashboardStats(data))
        onDataUpdate?.(data, false)
      })
      .catch(() => {
        if (abortController.signal.aborted) return
        setStats(null)
        setError(true)
        onDataUpdate?.([], false, true)
      })
      .finally(() => {
        if (!abortController.signal.aborted) {
          setLoading(false)
        }
      })

    return () => {
      abortController.abort()
    }
  }, [filters, isAdmin, onDataUpdate])

  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  function count(raw?: number) {
    if (error) return '—'
    const { displayValue, fullValue } = formatStatNumber(raw ?? 0, locale)
    return <span title={fullValue}>{displayValue}</span>
  }
  const average = (value?: number) =>
    error
      ? '—'
      : formatNumber(
          timeRangeMinutes > 0
            ? Number(((value ?? 0) / timeRangeMinutes).toFixed(3))
            : 0,
          locale
        )
  return (
    <section className='cxc-token-stats'>
      <CloudMetrics
        label={t('Token usage')}
        loading={loading}
        items={[
          {
            label: t('Tokens consumed'),
            value: count(stats?.totalTokens),
            icon: Layers3,
          },
          {
            label: t('API requests'),
            value: count(stats?.totalCount),
            icon: Zap,
            tone: 'purple',
          },
          {
            label: t('Usage charges'),
            value: error ? '—' : formatQuota(stats?.totalQuota ?? 0),
            icon: Coins,
            tone: 'orange',
          },
          {
            label: t('Models called'),
            value: count(modelCount),
            icon: ChartColumnIncreasing,
            tone: 'jade',
          },
        ]}
      />
      <dl className='cxc-token-details'>
        {[
          [t('Cache read tokens'), count(stats?.totalCacheReadTokens)],
          [t('Cache write tokens'), count(stats?.totalCacheCreationTokens)],
          [t('Average RPM'), average(stats?.totalCount)],
          [t('Average TPM'), average(stats?.totalTokens)],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <dt>{label}</dt>
            <dd>{loading ? '—' : value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
