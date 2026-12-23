import { CloudUpload, FolderClock, ArrowDownToLine } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { Input } from '@/components/ui/input'
import { formatLocalCurrencyAmount } from '@/lib/currency'

import { price } from '../media-library/api'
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
  const [traffic, setTraffic] = useState('20')
  const valid =
    Number.isInteger(Number(blocks)) &&
    Number(blocks) >= 0 &&
    Number(blocks) <= 1000 &&
    blocks !== '' &&
    traffic !== '' &&
    Number(traffic) >= 0 &&
    Number(traffic) <= 100000000
  const fees = [
    {
      icon: FolderClock,
      title: t('Temporary storage'),
      rate: t('1 GB included'),
      body: t(
        'Each account shares 1 GB across API keys. Assets expire 24 hours after the upload ticket is issued and are cleaned up asynchronously.'
      ),
    },
    {
      icon: CloudUpload,
      title: t('Long-term storage'),
      rate: t('¥15 / 100 GB / month'),
      body: t(
        'Annual payment is ¥180 per 100 GB. Buy multiple blocks or renew manually. Access stops at expiry. Renew within 7 days to restore access before deletion.'
      ),
    },
    {
      icon: ArrowDownToLine,
      title: t('Outbound traffic'),
      rate: t('¥0.15 / GB'),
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
              {t('Total outbound traffic (GB)')}
              <Input
                min={0}
                type='number'
                step='any'
                value={traffic}
                onChange={(e) => setTraffic(e.target.value)}
              />
            </label>
          </div>
          <div className='cx-storage-result' aria-live='polite'>
            <span>{t('Estimated total')}</span>
            <strong>
              {valid
                ? formatLocalCurrencyAmount(
                    price(Number(blocks), Number(months), Number(traffic)),
                    { digitsSmall: 6, digitsLarge: 6 }
                  )
                : '—'}
            </strong>
            {valid && (
              <small>
                {Number(blocks) * 100} GB · {t('Storage')}{' '}
                {formatLocalCurrencyAmount(
                  price(Number(blocks), Number(months))
                )}{' '}
                + {t('Traffic')}{' '}
                {formatLocalCurrencyAmount(price(0, 0, Number(traffic)), {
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
