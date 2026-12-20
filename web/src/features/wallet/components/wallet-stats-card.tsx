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
import { Link } from '@tanstack/react-router'
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  Wallet,
  Activity,
  ChartColumnIncreasing,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'

import type { UserWalletData } from '../types'

interface WalletStatsCardProps {
  user: UserWalletData | null
  loading?: boolean
}

export function WalletStatsCard(props: WalletStatsCardProps) {
  const { t } = useTranslation()
  const [hidden, setHidden] = useState(false)
  const { user, loading } = props
  const money = (quota?: number) => {
    if (hidden) return '••••••'
    return quota == null ? '—' : formatQuota(quota)
  }
  return (
    <section
      className='cxc-wallet-summary cxc-panel'
      aria-label={t('Balance and top-ups')}
      aria-busy={loading}
    >
      <div>
        <div>
          <Wallet size={18} />
          {t('Available balance')}
          <Button
            variant='ghost'
            size='icon-sm'
            aria-label={hidden ? t('Show balance') : t('Hide balance')}
            onClick={() => setHidden(!hidden)}
          >
            {hidden ? <EyeOff /> : <Eye />}
          </Button>
        </div>
        <strong>
          {loading ? <Skeleton className='h-8 w-24' /> : money(user?.quota)}
        </strong>
        <small>{t('Settled in Chinese yuan')}</small>
      </div>
      <Link to='/dashboard/$section' params={{ section: 'models' }}>
        <div>
          <ChartColumnIncreasing size={18} />
          {t('Total spend')}
        </div>
        <strong>
          {loading ? (
            <Skeleton className='h-7 w-20' />
          ) : (
            money(user?.used_quota)
          )}
        </strong>
        <span>
          {t('Token usage')} <ArrowUpRight size={14} />
        </span>
      </Link>
      <Link to='/usage-logs/$section' params={{ section: 'common' }}>
        <div>
          <Activity size={18} />
          {t('Total requests')}
        </div>
        <strong>
          {loading ? (
            <Skeleton className='h-7 w-20' />
          ) : (
            (user?.request_count?.toLocaleString() ?? '—')
          )}
        </strong>
        <span>
          {t('Request logs')} <ArrowUpRight size={14} />
        </span>
      </Link>
    </section>
  )
}
