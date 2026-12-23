import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatNumber } from '@/lib/format'

import { type Library, type Daily, type Order, GB, outbound } from './api'
import type { Editor } from './dialogs'
import { TrafficDetails } from './traffic-details'

export function Billing({
  data,
  admin,
  adminId,
  edit,
}: {
  data: Library
  admin: boolean
  adminId?: number
  edit: (d: Editor) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  })
  const bytes = (n: number) => `${formatNumber(n, locale)} B`
  const now = data.now
  const [day, setDay] = useState('')
  const rates = data.rates
  return (
    <div className='cxc-media-stack'>
      <section className='cxc-panel'>
        <h3>{t('Long-term storage')}</h3>
        <p>
          {t(
            '{{price}}/GB/month, sold in 100 GB blocks. Manual renewal only. Access stops at expiry. Renew within 7 days to keep your files.',
            { price: formatLocalCurrencyAmount(rates.storage_fen / 100) }
          )}
        </p>
        {(data.grants || []).map((g) => (
          <div className='cxc-media-line' key={g.id}>
            <strong>
              #{g.id} ·{' '}
              {formatNumber(
                (data.usage?.find((s) => s.grant_id === g.id)?.used || 0) / GB,
                locale
              )}{' '}
              / {g.blocks * 100} GB
            </strong>
            <span>
              {g.expires_at > now
                ? t('Expires')
                : t('Suspended · deletion scheduled')}{' '}
              {date.format(
                (g.expires_at + (g.expires_at > now ? 0 : 604800)) * 1000
              )}
            </span>
            {!admin && (
              <Button
                variant='outline'
                size='sm'
                onClick={() => edit({ action: 'buy', grant: g })}
              >
                {t('Renew storage')}
              </Button>
            )}
          </div>
        ))}
      </section>
      <section className='cxc-panel'>
        <h3>{t('Daily traffic')}</h3>
        <p>
          {t(
            'Beijing time · 00:00–08:00 {{idle}}/GB · 08:00–24:00 {{peak}}/GB. Billed by bytes sent at the rate when each request starts.',
            {
              idle: formatLocalCurrencyAmount(rates.off_peak_fen / 100),
              peak: formatLocalCurrencyAmount(rates.peak_fen / 100),
            }
          )}
        </p>
        <p>{t('Showing the latest 90 entries.')}</p>
        <p>
          {t(
            'Traffic is totaled daily in Beijing time and deducted from your wallet the next day. Partial GB are prorated. 1 GB = 1,000,000,000 bytes.'
          )}
        </p>
        {data.days?.some((d) => d.legacy_bytes > 0) && (
          <p>
            {t(
              'Older traffic was billed at the original rate. File details are available for new reads only.'
            )}
          </p>
        )}
        <p>{t('Select a date to see traffic by file.')}</p>
        {day && (
          <TrafficDetails
            key={day}
            adminId={adminId}
            day={day}
            onClose={() => setDay('')}
          />
        )}
        <StaticDataTable<Daily>
          data={data.days || []}
          getRowKey={(d) => d.day}
          columns={[
            {
              id: 'day',
              header: t('Date'),
              cell: (d) => (
                <Button variant='link' size='sm' onClick={() => setDay(d.day)}>
                  {d.day}
                </Button>
              ),
            },
            {
              id: 'upload',
              header: t('Free upload'),
              cell: (d) => bytes(d.upload),
            },
            {
              id: 'model',
              header: t('Model reads'),
              cell: (d) => bytes(d.model),
            },
            {
              id: 'preview',
              header: t('Preview'),
              cell: (d) => bytes(d.preview),
            },
            {
              id: 'download',
              header: t('Download'),
              cell: (d) => bytes(d.download),
            },
            {
              id: 'off_peak',
              header: t('Off-peak hours'),
              cell: (d) => bytes(d.off_peak),
            },
            { id: 'peak', header: t('Peak hours'), cell: (d) => bytes(d.peak) },
            {
              id: 'sum',
              header: t('Outbound traffic'),
              cell: (d) => bytes(outbound(d)),
            },
            {
              id: 'amount',
              header: t('Traffic fee'),
              cell: (d) =>
                formatLocalCurrencyAmount(Number(d.amount_cny), {
                  digitsSmall: 11,
                  digitsLarge: 11,
                }),
            },
            {
              id: 'status',
              header: t('Status'),
              cell: (d) => (d.settled ? t('Settled') : t('Pending settlement')),
            },
          ]}
        />
      </section>
      <section className='cxc-panel'>
        <h3>{t('Storage orders')}</h3>
        <p>{t('Showing the latest 90 entries.')}</p>
        <StaticDataTable<Order>
          data={data.orders || []}
          getRowKey={(o) => o.id}
          columns={[
            { id: 'id', header: t('Order ID'), cell: (o) => `#${o.id}` },
            {
              id: 'date',
              header: t('Date'),
              cell: (o) => date.format(o.created_at * 1000),
            },
            {
              id: 'plan',
              header: t('Storage'),
              cell: (o) => `#${o.grant_id} · ${o.blocks * 100} GB`,
            },
            {
              id: 'period',
              header: t('Billing period'),
              cell: (o) =>
                `${o.renewal ? t('Renewal') : t('Purchase')} · ${
                  o.months === 1 ? t('Monthly') : t('Yearly')
                }`,
            },
            {
              id: 'expiry',
              header: t('Expires'),
              cell: (o) => date.format(o.expires_at * 1000),
            },
            {
              id: 'amount',
              header: t('Amount'),
              cell: (o) => formatLocalCurrencyAmount(o.yuan),
            },
          ]}
        />
      </section>
    </div>
  )
}
