import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { getTransfers, type Transfer } from './api'

export function TrafficDetails(props: {
  adminId?: number
  day: string
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const uid = useAuthStore((s) => s.auth.user?.id)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const q = useQuery({
    queryKey: ['media', uid, 'traffic', props.adminId, props.day, filter, page],
    gcTime: 0,
    queryFn: ({ signal }) =>
      getTransfers(props.adminId, props.day, filter, page, signal),
  })
  const clock = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Shanghai',
    timeStyle: 'medium',
    hourCycle: 'h23',
  })
  const purposes = {
    model: t('Model reads'),
    preview: t('Preview'),
    download: t('Download'),
  }
  const fee = (value: string) =>
    formatLocalCurrencyAmount(Number(value), {
      locale,
      digitsSmall: 11,
      digitsLarge: 11,
    })
  function apply(id: string) {
    setPage(1)
    setDraft(id)
    setFilter(id)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      contentClassName='sm:max-w-5xl'
      bodyClassName='grid gap-4 text-sm tabular-nums'
      title={`${t('File traffic')} · ${props.day}`}
      description={t('Beijing time')}
    >
      <form
        className='flex flex-wrap gap-2'
        onSubmit={(event) => {
          event.preventDefault()
          apply(draft.trim())
        }}
      >
        <Input
          className='min-w-40 flex-1'
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={100}
          aria-label={t('Asset ID')}
          placeholder={t('Asset ID')}
        />
        <Button type='submit' variant='outline'>
          {t('Search')}
        </Button>
        {filter && (
          <Button type='button' variant='ghost' onClick={() => apply('')}>
            {t('Reset')}
          </Button>
        )}
      </form>
      {q.isPending && <LoadingState />}
      {q.isError && <ErrorState onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <div
            className='bg-muted flex flex-wrap justify-between gap-2 rounded-xl p-4 font-medium'
            aria-live='polite'
          >
            <span>
              {t('Outbound traffic')} · {formatNumber(q.data.bytes, locale)} B
            </span>
            <span>
              {t('Traffic fee')} · {fee(q.data.amount_cny)}
            </span>
          </div>
          <StaticDataTable<Transfer>
            data={q.data.items}
            getRowKey={(r) => r.id}
            columns={[
              {
                id: 'time',
                header: t('Beijing time'),
                cell: (r) => clock.format(r.started_at * 1000),
              },
              {
                id: 'file',
                header: t('Asset ID'),
                cell: (r) => (
                  <div className='grid max-w-64 gap-1'>
                    <Button
                      variant='link'
                      size='sm'
                      className='h-auto w-fit max-w-full justify-start p-0'
                      onClick={() => apply(r.asset_id)}
                    >
                      <span className='truncate'>
                        {r.filename || r.asset_id}
                      </span>
                    </Button>
                    <small className='text-muted-foreground break-all whitespace-normal'>
                      {r.asset_id}
                    </small>
                  </div>
                ),
              },
              {
                id: 'purpose',
                header: t('Type'),
                cell: (r) => purposes[r.purpose],
              },
              {
                id: 'bytes',
                header: t('Outbound traffic'),
                cell: (r) => `${formatNumber(r.bytes, locale)} B`,
              },
              {
                id: 'rate',
                header: t('Unit price'),
                cell: (r) =>
                  `${formatLocalCurrencyAmount(r.rate_fen / 100)}/GB`,
              },
              {
                id: 'amount',
                header: t('Traffic fee'),
                cell: (r) => fee(r.amount_cny),
              },
              {
                id: 'ref',
                header: t('Request ID'),
                cell: (r) => (
                  <div className='max-w-48 text-xs break-all whitespace-normal'>
                    {r.id}
                    {r.cloud_request_id && (
                      <p>
                        {r.provider.toUpperCase()} · {r.cloud_request_id}
                      </p>
                    )}
                  </div>
                ),
              },
            ]}
          />
          {(page > 1 || q.data.more) && (
            <div className='flex items-center justify-end gap-2'>
              <Button
                variant='outline'
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {t('Previous')}
              </Button>
              {page}
              <Button
                variant='outline'
                disabled={!q.data.more}
                onClick={() => setPage(page + 1)}
              >
                {t('Next')}
              </Button>
            </div>
          )}
        </>
      )}
    </Dialog>
  )
}
