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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Activity, ChartColumn, Coins, Layers3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CloudMetrics } from '@/features/cxy-console/metrics'
import { formatLogQuota } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getLogStats, getUserLogStats } from '../api'
import { buildApiParams } from '../lib/utils'
import { useLogsViewScope, useUsageLogsContext } from './usage-logs-provider'

const route = getRouteApi('/_authenticated/usage-logs/$section')

export function CommonLogsStats() {
  const { t } = useTranslation()
  const { isAdminView: isAdmin } = useLogsViewScope()
  const searchParams = route.useSearch()
  const { sensitiveVisible } = useUsageLogsContext()

  const userId = useAuthStore((s) => s.auth.user?.id)
  const {
    data: stats,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['usage-logs-stats', isAdmin, userId, searchParams],
    queryFn: async () => {
      const params = buildApiParams({
        page: 1,
        pageSize: 1,
        searchParams,
        columnFilters: [],
        isAdmin,
      })

      const result = isAdmin
        ? requireServerSuccess(await getLogStats(params))
        : requireServerSuccess(await getUserLogStats(params))

      return result.data
    },
  })
  const number = (value?: number) =>
    value == null ? '—' : value.toLocaleString('zh-CN')
  let money = stats?.quota == null ? '—' : formatLogQuota(stats.quota)
  if (!sensitiveVisible) money = '••••'
  return (
    <>
      <CloudMetrics
        label={t('Usage summary')}
        loading={isLoading}
        items={[
          {
            label: t('Usage'),
            value: money,
            icon: Coins,
            hint: t('Consumption records only'),
          },
          {
            label: t('Metered requests'),
            value: number(stats?.requests),
            icon: ChartColumn,
            tone: 'jade',
            hint: t('In the selected period'),
          },
          {
            label: t('Total tokens'),
            value: number(stats?.tokens),
            icon: Layers3,
            tone: 'purple',
            hint: t('Input and output combined'),
          },
          {
            label: 'RPM / TPM',
            value: (
              <>
                {number(stats?.rpm)} <span className='cxc-slash'>/</span>{' '}
                {number(stats?.tpm)}
              </>
            ),
            icon: Activity,
            hint: t('Last 60 seconds of the period'),
          },
        ]}
      />
      {isError && (
        <div className='text-destructive text-sm' role='alert'>
          {t('Failed to load usage statistics')}
        </div>
      )}
    </>
  )
}
