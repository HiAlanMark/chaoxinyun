import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { StaticDataTable } from '@/components/data-table'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toIntlLocale } from '@/i18n/languages'
import { api } from '@/lib/api'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { GB } from './api'

type Status =
  | 'matched'
  | 'pending'
  | 'different'
  | 'verification'
  | 'cloud_only'
  | 'gateway_only'
  | 'no_id'
type Row = {
  status: Status
  gateway: number
  cloud: number
  gateway_id: string
  request_id: string
  user_id: number
  asset_id: string
  started: number
}
type Report = {
  sync: {
    state:
      | 'active'
      | 'catching_up'
      | 'disabled'
      | 'unavailable'
      | 'waiting'
      | 'error'
    checked: number
    last_ok: number
  }
  files: number
  latest: number
  rejected: number
  totals: {
    status: Status
    requests: number
    gateway: number
    cloud: number
    amount_cny: string
  }[]
  items: Row[]
  more: boolean
}
export function Reconciliation({
  today,
  account,
}: {
  today: string
  account: string
}) {
  const { t, i18n } = useTranslation()
  const uid = useAuthStore((s) => s.auth.user?.id)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const clock = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'Asia/Shanghai',
  })
  const [provider, setProvider] = useState('oss')
  const [day, setDay] = useState(today)
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [cost, setCost] = useState('')
  const q = useQuery({
    queryKey: [
      'media',
      uid,
      'reconciliation',
      provider,
      day,
      account,
      status,
      page,
    ],
    gcTime: 0,
    refetchInterval: 60000,
    refetchOnWindowFocus: 'always',
    enabled: !!day,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<Report>(
        '/api/operations/media-reconciliation',
        {
          params: { provider, day, user_id: account || '0', status, page },
          signal,
          disableDuplicate: true,
        }
      )
      if (
        !data.sync ||
        !Array.isArray(data.items) ||
        !Array.isArray(data.totals)
      ) {
        throw new Error('media_reconciliation')
      }
      return data
    },
  })
  const labels = {
    matched: t('Matched'),
    pending: t('Awaiting logs'),
    different: t('Byte mismatch'),
    verification: t('Platform check'),
    cloud_only: t('Cloud only'),
    gateway_only: t('Gateway only'),
    no_id: t('Missing cloud ID'),
  }
  const states = {
    active: t('Log sync active'),
    catching_up: t('Catching up'),
    disabled: t('Log delivery is disabled'),
    unavailable: t('Storage is not configured'),
    waiting: t('Waiting for first sync'),
    error: t('Log sync failed'),
  }
  const r = q.data
  const totals = r?.totals || []
  const gateway = totals.reduce((n, x) => n + x.gateway, 0)
  const cloud = totals.reduce((n, x) => n + x.cloud, 0)
  const revenue = totals.reduce((n, x) => n + Number(x.amount_cny), 0)
  const money = (n: number) =>
    formatLocalCurrencyAmount(n, { locale, digitsSmall: 11, digitsLarge: 5 })
  const bytes = (n: number) => `${formatNumber(n, locale)} B`
  const hasLogs = !!r?.files
  const estimate =
    cost !== '' &&
    Number.isFinite(Number(cost)) &&
    Number(cost) >= 0 &&
    Number(cost) <= 10000 &&
    hasLogs &&
    r?.sync.state === 'active' &&
    cloud > 0
  const stamp = (n: number) => (n ? clock.format(n * 1000) : '—')
  return (
    <div className='cxc-media-stack'>
      <section className='cxc-panel'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <Tabs
            value={provider}
            onValueChange={(v) => {
              setProvider(String(v))
              setCost('')
              setPage(1)
            }}
          >
            <TabsList>
              <TabsTrigger value='oss'>OSS</TabsTrigger>
              <TabsTrigger value='tos'>TOS</TabsTrigger>
            </TabsList>
          </Tabs>
          <label className='flex items-center gap-2 text-sm'>
            {t('Beijing time')}
            <Input
              type='date'
              className='w-fit'
              max={today}
              value={day}
              onChange={(e) => {
                setDay(e.target.value)
                setPage(1)
              }}
            />
          </label>
        </div>
        {r && (
          <div className='mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm'>
            <strong
              className={
                r.sync.state === 'active'
                  ? 'text-primary'
                  : 'text-amber-700 dark:text-amber-400'
              }
            >
              {states[r.sync.state]}
            </strong>
            <span>
              {t('Last successful sync')} · {stamp(r.sync.last_ok)}
            </span>
            <span>
              {t('Last imported file')} · {stamp(r.latest)}
            </span>
            {r.rejected > 0 && (
              <span className='text-destructive'>
                {t('Unparsed log entries')} · {formatNumber(r.rejected, locale)}
              </span>
            )}
          </div>
        )}
        {r && r.sync.state !== 'active' && r.sync.checked > 0 && (
          <p>
            {t('Last check')} · {stamp(r.sync.checked)} ·{' '}
            {t('Automatic check every 15 minutes')}
          </p>
        )}
        {r && !hasLogs && r.sync.state === 'active' && (
          <p>
            {t(
              'Waiting for the first log file. The system checks every 15 minutes.'
            )}
          </p>
        )}
        <p>
          {t(
            'Logs may arrive up to 24 hours later. Differences never trigger a second charge.'
          )}
        </p>
        {provider === 'tos' && (
          <p>
            {t('TOS reports Content-Length. Interrupted downloads can differ.')}
          </p>
        )}
      </section>
      {day && q.isPending && <LoadingState />}
      {q.isError && <ErrorState onRetry={() => void q.refetch()} />}
      {r && (
        <>
          <div className='cxc-media-stats'>
            <section className='cxc-panel'>
              <h3>{t('Gateway traffic')}</h3>
              <strong>{bytes(gateway)}</strong>
              <p>
                {t('Traffic fee')} · {money(revenue)}
              </p>
            </section>
            <section className='cxc-panel'>
              <h3>{t('Cloud traffic')}</h3>
              <strong>{hasLogs ? bytes(cloud) : '—'}</strong>
              <p>
                {t('Platform check')} ·{' '}
                {hasLogs
                  ? bytes(
                      totals.find((x) => x.status === 'verification')?.cloud ||
                        0
                    )
                  : '—'}
              </p>
            </section>
            <section className='cxc-panel'>
              <label className='flex items-center justify-between gap-3 font-medium'>
                {t('Cloud cost')} (¥/GB)
                <Input
                  className='w-24'
                  type='number'
                  min={0}
                  max={10000}
                  step='any'
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                />
              </label>
              <p>
                {t('Estimated cost')} ·{' '}
                {estimate ? money((Number(cost) * cloud) / GB) : '—'}
              </p>
              <p>
                {t('Estimated margin')} ·{' '}
                {estimate ? money(revenue - (Number(cost) * cloud) / GB) : '—'}
              </p>
              <p>
                {t(
                  'Estimate only. Enter your effective cloud rate. This does not change customer prices.'
                )}
              </p>
            </section>
          </div>
          <section className='cxc-panel grid gap-4'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <h3>{t('Traffic reconciliation')}</h3>
              <CloudSelect
                label={t('Status')}
                value={status}
                onChange={(s) => {
                  setStatus(s)
                  setPage(1)
                }}
                options={[
                  { value: '', label: t('All') },
                  ...Object.entries(labels).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
              />
            </div>
            <div className='flex flex-wrap gap-2'>
              {totals.map((x) => (
                <Button
                  key={x.status}
                  size='sm'
                  variant={status === x.status ? 'default' : 'outline'}
                  onClick={() => {
                    setStatus(x.status === status ? '' : x.status)
                    setPage(1)
                  }}
                >
                  {labels[x.status]} · {formatNumber(x.requests, locale)}
                </Button>
              ))}
            </div>
            <StaticDataTable<Row>
              data={r.items}
              getRowKey={(x) => x.gateway_id || x.request_id}
              columns={[
                {
                  id: 'time',
                  header: t('Beijing time'),
                  cell: (x) => stamp(x.started),
                },
                {
                  id: 'result',
                  header: t('Status'),
                  cell: (x) => labels[x.status],
                },
                {
                  id: 'file',
                  header: t('Asset ID'),
                  cell: (x) => (
                    <div className='max-w-64 break-all whitespace-normal'>
                      #{x.user_id}
                      <p>{x.asset_id}</p>
                    </div>
                  ),
                },
                {
                  id: 'gateway',
                  header: t('Gateway traffic'),
                  cell: (x) => (x.gateway_id ? bytes(x.gateway) : '—'),
                },
                {
                  id: 'cloud',
                  header: t('Cloud traffic'),
                  cell: (x) =>
                    x.gateway_id &&
                    x.status !== 'matched' &&
                    x.status !== 'different'
                      ? '—'
                      : bytes(x.cloud),
                },
                {
                  id: 'ids',
                  header: t('Request ID'),
                  cell: (x) => (
                    <div className='max-w-64 break-all whitespace-normal'>
                      {x.request_id || '—'}
                      <p>{x.gateway_id}</p>
                    </div>
                  ),
                },
              ]}
            />
            {(r.more || page > 1) && (
              <div className='flex items-center justify-end gap-2'>
                <Button
                  variant='outline'
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  {t('Previous')}
                </Button>
                {page}
                <Button
                  variant='outline'
                  disabled={!r.more}
                  onClick={() => setPage(page + 1)}
                >
                  {t('Next')}
                </Button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
