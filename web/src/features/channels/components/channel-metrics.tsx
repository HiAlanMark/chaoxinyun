import { CircleCheck, CirclePause, Network, Timer } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CloudMetrics } from '@/features/cxy-console/metrics'

import type { ChannelSummary } from '../types'

export function ChannelMetrics({
  summary,
  loading,
  masked,
}: {
  summary?: ChannelSummary
  loading?: boolean
  masked?: boolean
}) {
  const { t } = useTranslation()
  const count = (value?: number) =>
    masked ? '••••' : (value?.toLocaleString('zh-CN') ?? '—')
  const average = summary?.tested
    ? Math.round(summary.response_sum / summary.tested)
    : undefined
  const enabled = summary?.total
    ? Math.round((summary.enabled / summary.total) * 100)
    : undefined
  return (
    <CloudMetrics
      label={t('Channel overview')}
      loading={loading}
      items={[
        {
          label: t('Channel count'),
          value: count(summary?.total),
          icon: Network,
          hint: (
            <>
              {t('Channel types')} · {count(summary?.types)}
            </>
          ),
        },
        {
          label: t('Enabled'),
          value: count(summary?.enabled),
          icon: CircleCheck,
          tone: 'jade',
          hint:
            enabled == null ? (
              t('Enabled ratio')
            ) : (
              <>
                {t('Enabled ratio')} · {count(enabled)}%
              </>
            ),
        },
        {
          label: t('Disabled'),
          value: count(summary ? summary.total - summary.enabled : undefined),
          icon: CirclePause,
          tone: summary && summary.total > summary.enabled ? 'orange' : 'slate',
          hint: t('Manual and automatic'),
        },
        {
          label: t('Average response'),
          value:
            average == null ? (
              '—'
            ) : (
              <>
                {count(average)}
                <small> ms</small>
              </>
            ),
          icon: Timer,
          tone: 'purple',
          hint: (
            <>
              {t('Latest valid tests')} · {count(summary?.tested)}
            </>
          ),
        },
      ]}
    />
  )
}
