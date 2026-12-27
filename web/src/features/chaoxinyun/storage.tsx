import { useQuery } from '@tanstack/react-query'
import { CloudUpload, FolderClock, ArrowDownToLine } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Input } from '@/components/ui/input'
import { formatLocalCurrencyAmount } from '@/lib/currency'

import { getMediaPrices, price } from '../media-library/api'
import { Portal } from './index'
import { PageHeader } from './page-header'

import './storage.css'

export function StoragePage() {
  return <Portal page='storage' needsInventory={false} reader={Storage} />
}
function Storage() {
  const { t } = useTranslation()
  const [blocks, setBlocks] = useState('1')
  const [months, setMonths] = useState('1')
  const [idle, setIdle] = useState('5')
  const [peak, setPeak] = useState('15')
  const prices = useQuery({
    queryKey: ['media-rates'],
    queryFn: getMediaPrices,
    refetchInterval: 60000,
  })
  if (prices.isPending) return <LoadingState />
  if (!prices.data || prices.isError) {
    return <ErrorState onRetry={() => void prices.refetch()} />
  }
  const rates = prices.data
  const storage = price(rates, Number(blocks), Number(months))
  const trafficFee = price(rates, 0, 0, Number(idle), Number(peak))
  const valid =
    Number.isInteger(Number(blocks)) &&
    Number(blocks) >= 0 &&
    Number(blocks) <= 1000 &&
    blocks !== '' &&
    [idle, peak].every(
      (v) => v !== '' && Number(v) >= 0 && Number(v) <= 100000000
    )
  const fees = [
    {
      icon: FolderClock,
      title: t('Temporary storage'),
      rate: t('1 GB included'),
      body: t(
        'Each account shares 1 GB across API keys for per-task transit. Temporary assets are cleaned up immediately once upstream returns the generation result (or after 24 hours if unused).'
      ),
    },
    {
      icon: CloudUpload,
      title: t('Long-term storage'),
      rate: `${formatLocalCurrencyAmount(rates.storage_fen / 100)} / GB / ${t(
        'month'
      )}`,
      body: t(
        '100 GB minimum · {{monthly}} monthly or {{yearly}} yearly per block. Manual renewal with a 7-day grace period.',
        {
          monthly: formatLocalCurrencyAmount(price(rates, 1, 1)),
          yearly: formatLocalCurrencyAmount(price(rates, 1, 12)),
        }
      ),
    },
    {
      icon: ArrowDownToLine,
      title: t('Outbound traffic'),
      rate: (
        <span className='cx-storage-periods'>
          {[
            [t('Off-peak hours'), '00:00–08:00', rates.off_peak_fen],
            [t('Peak hours'), '08:00–24:00', rates.peak_fen],
          ].map(([label, time, fen]) => (
            <span key={time}>
              <span>
                {label} · {time}
              </span>
              <b>{formatLocalCurrencyAmount(Number(fen) / 100)} / GB</b>
            </span>
          ))}
        </span>
      ),
      body: t(
        'Model reads, previews and downloads count actual bytes, including repeat reads. Uploads and platform checks are free. Model fees are separate.'
      ),
    },
  ]
  return (
    <>
      <PageHeader
        title={t('Chaoxinyun media library')}
        summary={t(
          'Organize images, video and audio. Start with 1 GB of temporary storage and keep reusable media on monthly or annual plans.'
        )}
        primary={{ href: '/media-library', label: t('Open media library') }}
        secondary={{ href: '/guide/assets', label: t('API documentation') }}
        art={<img src='/cxy/storage.svg' alt='' width='660' height='410' />}
      />
      <section className='cx-container cx-storage'>
        <h2>{t('Storage and traffic pricing')}</h2>
        <div className='cx-storage-grid'>
          {fees.map((f) => (
            <article key={f.title}>
              <h3>
                <f.icon size={21} />
                {f.title}
              </h3>
              <strong>{f.rate}</strong>
              <p>{f.body}</p>
            </article>
          ))}
        </div>
        <div className='cx-storage-estimate'>
          <div>
            <h2>{t('Estimate your costs')}</h2>
            <p>
              {t(
                'Traffic is totaled daily in Beijing time and deducted from your wallet the next day. Partial GB are prorated. 1 GB = 1,000,000,000 bytes.'
              )}
            </p>
          </div>
          <div className='cx-storage-inputs'>
            <label>
              {t('100 GB blocks')}
              <Input
                type='number'
                min={0}
                max={1000}
                value={blocks}
                onChange={(e) => setBlocks(e.target.value)}
              />
            </label>
            <div>
              {t('Billing period')}
              <CloudSelect
                label={t('Billing period')}
                value={months}
                onChange={setMonths}
                options={[
                  { value: '1', label: t('Monthly') },
                  { value: '12', label: t('Yearly') },
                ]}
              />
            </div>
            <label>
              {t('Off-peak hours')} (GB)
              <Input
                min={0}
                type='number'
                step='any'
                value={idle}
                onChange={(e) => setIdle(e.target.value)}
              />
            </label>
            <label>
              {t('Peak hours')} (GB)
              <Input
                min={0}
                type='number'
                step='any'
                value={peak}
                onChange={(e) => setPeak(e.target.value)}
              />
            </label>
          </div>
          <div className='cx-storage-result' aria-live='polite'>
            <span>{t('Estimated total')}</span>
            <strong>
              {valid
                ? formatLocalCurrencyAmount(storage + trafficFee, {
                    digitsSmall: 6,
                    digitsLarge: 6,
                  })
                : '—'}
            </strong>
            {valid && (
              <small>
                {Number(blocks) * 100} GB · {t('Storage')}{' '}
                {formatLocalCurrencyAmount(storage)} + {t('Traffic')}{' '}
                {formatLocalCurrencyAmount(trafficFee, {
                  digitsSmall: 6,
                  digitsLarge: 6,
                })}
              </small>
            )}
          </div>
        </div>
        <p>
          {t(
            'Use zero blocks to estimate traffic for temporary assets only. Buying long-term storage does not automatically move your temporary files.'
          )}
        </p>
      </section>
    </>
  )
}
