import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { StaticDataTable } from '@/components/data-table'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import {
  FieldGroup,
  Field,
  FieldLabel,
  FieldError,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { api } from '@/lib/api'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

import { validRates, type Rates } from './api'

const url = '/api/operations/media-prices'
type Change = Rates & { operator: number; created_at: number }
type History = { rates: Rates; history: Change[] }
const amount = z
  .string()
  .regex(/^\d{1,4}(?:\.\d{1,2})?$/)
  .refine((s) => Number(s) > 0 && Number(s) <= 1000)
const schema = z.object({
  storage_fen: amount,
  off_peak_fen: amount,
  peak_fen: amount,
})
const fields = ['storage_fen', 'off_peak_fen', 'peak_fen'] as const
const money = (fen: number) => formatLocalCurrencyAmount(fen / 100)
const yuan = (fen: number) => (fen / 100).toFixed(2)
const fen = (value: string) => Math.round(Number(value) * 100)

export function MediaPricing() {
  const uid = useAuthStore((s) => s.auth.user?.id)
  const query = useQuery({
    queryKey: ['media-pricing-history', uid],
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async () => {
      const { data } = await api.get<History>(url)
      if (!validRates(data.rates) || !Array.isArray(data.history)) {
        throw new Error('media_prices')
      }
      return data
    },
  })
  if (query.isPending) return <LoadingState />
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />
  return <RateEditor key={query.data.rates.revision} {...query.data} />
}
function RateEditor({ rates, history }: History) {
  const { t, i18n } = useTranslation()
  const cache = useQueryClient()
  const clock = new Intl.DateTimeFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language),
    { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Shanghai' }
  )
  const labels = {
    storage_fen: `${t('Long-term storage')} (¥/GB/${t('month')})`,
    off_peak_fen: `${t('Off-peak hours')} · 00:00–08:00 (¥/GB)`,
    peak_fen: `${t('Peak hours')} · 08:00–24:00 (¥/GB)`,
  }
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      storage_fen: yuan(rates.storage_fen),
      off_peak_fen: yuan(rates.off_peak_fen),
      peak_fen: yuan(rates.peak_fen),
    },
  })
  const [proposal, setProposal] = useState<Rates>()
  const save = useMutation({
    mutationFn: async (next: Rates) => {
      const { data } = await api.put<Change>(url, next)
      if (!validRates(data) || data.revision !== next.revision + 1) {
        throw new Error('media_prices')
      }
      return data
    },
    onSuccess: () => {
      setProposal(undefined)
      toast.success(t('Saved successfully'))
      for (const key of ['media-pricing-history', 'media-rates', 'media']) {
        void cache.invalidateQueries({ queryKey: [key] })
      }
    },
    onError: (error) => {
      setProposal(undefined)
      if (isAxiosError(error) && error.response?.status === 409) {
        toast.error(
          t('Prices changed. Review the new prices before confirming.')
        )
        void cache.invalidateQueries({ queryKey: ['media-pricing-history'] })
        return
      }
      handleServerError(error, t('Failed to save settings'))
    },
  })
  return (
    <div className='grid min-w-0 gap-5 overflow-y-auto pb-8'>
      <form
        className='cxc-panel grid min-w-0 gap-5 p-5'
        onSubmit={form.handleSubmit((v) =>
          setProposal({
            revision: rates.revision,
            storage_fen: fen(v.storage_fen),
            off_peak_fen: fen(v.off_peak_fen),
            peak_fen: fen(v.peak_fen),
          })
        )}
      >
        <div>
          <h3 className='font-semibold'>
            {t('Media storage and traffic')} · CNY
          </h3>
          <p className='text-muted-foreground mt-2 text-sm'>
            {t(
              'Prices apply to new reads, purchases and renewals. Existing charges stay unchanged.'
            )}{' '}
            {t('Beijing time')} · 100 GB × 1–1,000
          </p>
        </div>
        <FieldGroup className='grid gap-4 lg:grid-cols-3'>
          {fields.map((k) => (
            <Field key={k} data-invalid={!!form.formState.errors[k]}>
              <FieldLabel htmlFor={k}>{labels[k]}</FieldLabel>
              <Input
                id={k}
                inputMode='decimal'
                autoComplete='off'
                aria-invalid={!!form.formState.errors[k]}
                {...form.register(k)}
              />
              {form.formState.errors[k] && (
                <FieldError>
                  {t('Enter ¥0.01 to ¥1,000.00 with up to two decimals.')}
                </FieldError>
              )}
            </Field>
          ))}
        </FieldGroup>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <span className='text-muted-foreground text-sm'>
            100 GB · {t('Monthly')} {money(rates.storage_fen * 100)} ·{' '}
            {t('Yearly')} {money(rates.storage_fen * 1200)}
          </span>
          <Button
            disabled={!form.formState.isDirty || save.isPending}
            type='submit'
          >
            {t('Save changes')}
          </Button>
        </div>
      </form>
      <section className='cxc-panel grid min-w-0 gap-3 p-5'>
        <h3 className='font-semibold'>{t('Price history')}</h3>
        <StaticDataTable<Change>
          data={history}
          getRowKey={(c) => c.revision}
          columns={[
            {
              id: 'date',
              header: t('Beijing time'),
              cell: (c) => clock.format(c.created_at * 1000),
            },
            {
              id: 'operator',
              header: t('Operator'),
              cell: (c) => `#${c.operator}`,
            },
            ...fields.map((k) => ({
              id: k,
              header: labels[k],
              cell: (c: Change) => money(c[k]),
            })),
          ]}
        />
      </section>
      {proposal && (
        <ConfirmDialog
          open
          onOpenChange={(v) => {
            if (!v && !save.isPending) setProposal(undefined)
          }}
          title={t('Media storage and traffic')}
          desc={t(
            'Prices apply to new reads, purchases and renewals. Existing charges stay unchanged.'
          )}
          isLoading={save.isPending}
          disabled={fields.every((k) => rates[k] === proposal[k])}
          confirmText={t('Save changes')}
          handleConfirm={() => save.mutate(proposal)}
        >
          {fields.map((k) => (
            <div
              key={k}
              className='flex flex-wrap justify-between gap-2 text-sm'
            >
              <span>{labels[k]}</span>
              <b>
                {money(rates[k])} → {money(proposal[k])}
              </b>
            </div>
          ))}
        </ConfirmDialog>
      )}
    </div>
  )
}
