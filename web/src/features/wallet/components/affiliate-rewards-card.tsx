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
import {
  ChartColumn,
  CopyCheck,
  Gift,
  Info,
  Link2,
  RefreshCw,
  Users,
  Wallet,
  ArrowRight,
  QrCode,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { getInvitationSummary } from '../api'
import type { UserWalletData } from '../types'

import '@/features/cxy-console/invitations.css'

interface AffiliateRewardsCardProps {
  user: UserWalletData | null
  affiliateCode: string
  affiliateLink: string
  onTransfer: () => void
  onRefresh: () => Promise<unknown>
  complianceConfirmed: boolean
  loading?: boolean
}
export function AffiliateRewardsCard({
  user,
  affiliateLink,
  affiliateCode,
  onTransfer,
  onRefresh,
  complianceConfirmed,
  loading,
}: AffiliateRewardsCardProps) {
  const { t } = useTranslation()
  const [period, setPeriod] = useState(7)
  const minimum = Math.ceil(
    useSystemConfigStore((s) => s.config.currency.quotaPerUnit)
  )
  const summary = useQuery({
    queryKey: ['invite-summary', user?.id],
    queryFn: getInvitationSummary,
    enabled: !!user?.id,
    staleTime: 30000,
    retry: 1,
  })
  const stats = summary.data
  const days = stats?.days.slice(-period) ?? []
  const peak = Math.max(1, ...days.map((d) => d.count))
  const registrations = days.reduce((total, d) => total + d.count, 0)
  const earned = user?.aff_history_quota ?? 0
  const rewards = user?.aff_quota ?? 0
  const canTransfer =
    complianceConfirmed &&
    stats?.transfer_enabled === true &&
    rewards >= minimum &&
    minimum > 0
  const local =
    typeof window !== 'undefined' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
  const reload = () => {
    void onRefresh()
    if (user?.id) void summary.refetch()
  }
  const registrationCopy = t(
    'Sign up for Chaoxinyun using my invitation link. {{url}}',
    { url: affiliateLink }
  )
  const loadFailed = summary.isError || (!loading && !user)
  const transferLocked =
    !complianceConfirmed || stats?.transfer_enabled === false
  const fallbackRule = stats
    ? t('New referral rewards are currently off.')
    : t('Check the current reward settings before sharing.')
  const panels = [
    {
      name: t('Successful registrations'),
      value: stats ? String(stats.total) : '—',
      icon: Users,
      desc: t('Includes registrations without a reward'),
    },
    {
      name: t('Total Earned'),
      value: user ? formatQuota(earned) : '—',
      icon: Gift,
      desc: t('Rewarded invitations: {{count}}', {
        count: user?.aff_count ?? 0,
      }),
    },
    {
      name: t('Transferred to balance'),
      value: user ? formatQuota(Math.max(0, earned - rewards)) : '—',
      icon: CopyCheck,
      desc: t('Already credited to your balance'),
    },
    {
      name: t('Available Rewards'),
      value: user ? formatQuota(rewards) : '—',
      icon: Wallet,
      desc: t('Minimum transfer {{amount}}', { amount: formatQuota(minimum) }),
    },
  ]
  return (
    <div className='cxc-invite'>
      <section className='cxc-invite-share cxc-panel'>
        <div>
          <h2>
            <Gift size={22} />
            {t('Invite developers to Chaoxinyun')}
          </h2>
          <p>
            {stats?.rewards_enabled
              ? t('You earn {{amount}} for each qualifying new registration.', {
                  amount: formatQuota(stats.inviter_quota),
                })
              : t('Share your link to track new registrations.')}
          </p>
        </div>
        <div className='cxc-share-field'>
          {loading && <Skeleton className='h-12 w-full' />}
          {!loading && affiliateLink && (
            <>
              <div className='cxc-share-url'>
                <Link2 size={17} />
                <input
                  aria-label={t('Invite link')}
                  value={affiliateLink}
                  readOnly
                  onFocus={(e) => e.target.select()}
                />
                <CopyButton
                  value={affiliateLink}
                  variant='default'
                  size='default'
                  aria-label={t('Copy referral link')}
                >
                  {t('Copy link')}
                </CopyButton>
              </div>
              <div className='cxc-share-more'>
                <span>
                  {t('Invitation code')} <strong>{affiliateCode}</strong>
                  <CopyButton
                    value={affiliateCode}
                    tooltip={t('Copy invitation code')}
                  />
                </span>
                <CopyButton
                  value={registrationCopy}
                  size='sm'
                  aria-label={t('Copy invitation message')}
                >
                  {t('Copy invitation message')}
                </CopyButton>
                {!local && (
                  <Dialog>
                    <DialogTrigger>
                      <QrCode size={16} />
                      {t('QR code')}
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>{t('Scan to register')}</DialogTitle>
                        <DialogDescription>
                          {t('Share this code to open your registration link.')}
                        </DialogDescription>
                      </DialogHeader>
                      <div className='mx-auto rounded-lg bg-white p-4'>
                        <QRCodeSVG
                          size={202}
                          value={affiliateLink}
                          marginSize={4}
                        />
                      </div>
                    </DialogContent>
                  </Dialog>
                )}
              </div>
            </>
          )}
          {!loading && !affiliateLink && (
            <button type='button' className='cxc-outline' onClick={reload}>
              {t('Retry')}
            </button>
          )}
        </div>
        {local && (
          <p className='cxc-invite-local'>
            <Info size={14} />
            {t(
              'This local link works only on this computer. Share your public site link after deployment.'
            )}
          </p>
        )}
      </section>
      <div className='cxc-invite-metrics'>
        {panels.map(({ name, icon: Icon, value, desc }) => (
          <section className='cxc-panel' key={name}>
            <h3>
              <Icon size={17} />
              {name}
            </h3>
            <strong>{loading ? '—' : value}</strong>
            <p>{desc}</p>
          </section>
        ))}
      </div>
      <div className='cxc-invite-lower'>
        <section className='cxc-panel cxc-invite-chart'>
          <header>
            <h2>
              <ChartColumn size={19} />
              {t('New registrations')}
            </h2>
            <div className='cxc-period-picks'>
              {[7, 30].map((n) => (
                <button
                  key={n}
                  type='button'
                  aria-pressed={n === period}
                  onClick={() => setPeriod(n)}
                >
                  {n === 7 ? t('Last 7 days') : t('Last 30 days')}
                </button>
              ))}
            </div>
            <button
              type='button'
              className='cxc-invite-refresh'
              disabled={summary.isFetching || loading}
              onClick={reload}
              aria-label={t('Refresh')}
            >
              <RefreshCw
                size={16}
                className={summary.isFetching ? 'animate-spin' : ''}
              />
            </button>
          </header>
          {loadFailed && (
            <div className='cxc-invite-error'>
              <p>{t('Registration data unavailable')}</p>
              <button type='button' className='cxc-link' onClick={reload}>
                {t('Retry')}
              </button>
            </div>
          )}
          {!loadFailed && !stats && <Skeleton className='mt-5 h-48 w-full' />}
          {!loadFailed && stats && (
            <>
              <div className='cxc-invite-range'>
                <strong>{registrations}</strong>
                <span>
                  {days[0]?.date} — {days.at(-1)?.date} · {t('Beijing time')}
                </span>
              </div>
              <div className='cxc-invite-plot'>
                {days.map(({ date, count }, index) => (
                  <div
                    className='cxc-invite-day'
                    key={date}
                    title={`${date} · ${count}`}
                    aria-label={`${date} · ${count}`}
                    role='img'
                  >
                    {count > 0 && (
                      <div style={{ height: `${(100 * count) / peak}%` }}>
                        {period === 7 && <span>{count}</span>}
                      </div>
                    )}
                    <small>
                      {period === 7 || index % 6 === 0
                        ? date.slice(5).replace('-', '/')
                        : ''}
                    </small>
                  </div>
                ))}
                {registrations === 0 && (
                  <span className='cxc-invite-empty'>
                    {t('No registrations during this period')}
                  </span>
                )}
              </div>
            </>
          )}
        </section>
        <section className='cxc-panel cxc-invite-rules'>
          <h2>
            <Wallet size={18} />
            {t('Reward rules')}
          </h2>
          <ol>
            <li>
              {t(
                'A new user opens your link and completes phone registration.'
              )}
            </li>
            <li>
              {stats?.rewards_enabled
                ? t(
                    'Each qualifying signup credits {{amount}} to available rewards.',
                    { amount: formatQuota(stats.inviter_quota) }
                  )
                : fallbackRule}
            </li>
            {stats?.transfer_enabled && stats.invitee_quota > 0 && (
              <li>
                {t('The new user receives {{amount}} in extra credit.', {
                  amount: formatQuota(stats.invitee_quota),
                })}
              </li>
            )}
            <li>
              {t(
                'Transfer at least {{amount}} at a time to use rewards for API calls.',
                { amount: formatQuota(minimum) }
              )}
            </li>
          </ol>
          {transferLocked && (
            <p role='status'>
              {t(
                'Referral reward transfer is disabled until the administrator confirms compliance terms.'
              )}
            </p>
          )}
          {!transferLocked && !!stats && rewards < minimum && (
            <p>
              {t('You need {{amount}} more to transfer.', {
                amount: formatQuota(minimum - rewards),
              })}
            </p>
          )}
          <button
            type='button'
            className='cxc-primary'
            onClick={onTransfer}
            disabled={!canTransfer || loading}
          >
            {t('Transfer to Balance')}
            <ArrowRight size={15} />
          </button>
        </section>
      </div>
    </div>
  )
}
