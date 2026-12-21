import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { IconAlipay } from '@/assets/brand-icons'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'

import { getAlipayPageStatus } from '../api'

export function AlipayPageStatus({ confirmed }: { confirmed: boolean }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const queryKey = ['alipay-page-status', confirmed]
  const check = useMutation({
    mutationFn: () => getAlipayPageStatus(true),
    onSuccess: (info) => client.setQueryData(queryKey, info),
  })
  const status = useQuery({
    queryKey,
    queryFn: () => getAlipayPageStatus(),
    staleTime: 15000,
    retry: 1,
  })
  const info = status.data
  const enabled =
    !check.isError &&
    info?.gateway === 'ready' &&
    info.configured &&
    info.cny &&
    info.confirmed &&
    confirmed
  function label() {
    if (status.isError || check.isError) return t('Payment status unavailable')
    if (!info) return t('Loading...')
    if (!info.configured) return t('Server credentials missing')
    if (info.gateway === 'offline') return t('Alipay app not online')
    if (info.gateway === 'unchecked') return t('Gateway check pending')
    if (info.gateway !== 'ready') return t('Alipay gateway check failed')
    if (!info.cny) return t('CNY settlement required')
    if (!confirmed || !info.confirmed) {
      return t('Awaiting compliance confirmation')
    }
    return t('Enabled')
  }
  return (
    <section className='bg-card mb-5 flex flex-wrap items-start gap-3 rounded-xl border p-5'>
      <IconAlipay className='text-primary size-7 shrink-0' />
      <div className='min-w-0 flex-1 basis-64 space-y-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <h3 className='text-base font-semibold'>
            {t('Alipay · Desktop website')}
          </h3>
          <span
            role='status'
            className={
              enabled
                ? 'bg-primary/10 text-primary rounded-md px-2 py-1 text-xs'
                : 'bg-muted text-muted-foreground rounded-md px-2 py-1 text-xs'
            }
          >
            {label()}
          </span>
        </div>
        <p className='text-muted-foreground text-sm'>
          {t(
            'CNY wallet top-ups only. Merchant keys are managed on the server.'
          )}
        </p>
        {info?.notify_url && (
          <div className='flex flex-wrap items-center gap-2 text-sm'>
            <span className='text-muted-foreground'>
              {t('Notification URL')}
            </span>
            <code className='min-w-0 break-all'>{info.notify_url}</code>
            <CopyButton value={info.notify_url} />
          </div>
        )}
      </div>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={status.isFetching || check.isPending}
        title={t(
          'Checks the gateway with a read-only query. No payment is created.'
        )}
        onClick={() => check.mutate()}
      >
        {check.isPending ? t('Loading...') : t('Check connection')}
      </Button>
    </section>
  )
}
