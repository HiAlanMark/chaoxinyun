import { isAxiosError } from 'axios'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { CloudSelect } from '@/components/cloud-select'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { toIntlLocale } from '@/i18n/languages'
import { getSelf } from '@/lib/api'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { useAuthStore } from '@/stores/auth-store'

import {
  type Asset,
  type Grant,
  type Library,
  type StorageProvider,
  assetAction,
  orderSpace,
  uploadAsset,
  price,
  mediaTypes,
  inspectAsset,
} from './api'

export type Editor =
  | { action: 'buy'; grant?: Grant }
  | { action: 'upload' }
  | {
      action: 'preview' | 'download' | 'delete' | 'rename' | 'save' | 'check'
      asset: Asset
    }
export function MediaDialog(props: {
  editor: Editor
  data: Library
  close: () => void
  refresh: () => void
}) {
  const { t, i18n } = useTranslation()
  const d = props.editor
  const a = 'asset' in d ? d.asset : undefined
  const renew = d.action === 'buy' ? d.grant : undefined
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(a?.filename || '')
  const selector = useId()
  const providers = props.data.providers ?? []
  const [provider, setProvider] = useState<StorageProvider | undefined>(
    providers[0]
  )
  const available = provider && providers.includes(provider)
  const incompatible = provider === 'tos' && file?.type === 'video/webm'
  const [blocks, setBlocks] = useState(String(renew?.blocks || 1))
  const [months, setMonths] = useState('1')
  const [key] = useState(() => crypto.randomUUID())
  const [url, setURL] = useState('')
  const active = (props.data.grants || []).filter(
    (g) => g.expires_at > props.data.now
  )
  const [space, setSpace] = useState(
    d.action === 'save' ? String(active[0]?.id || '') : '0'
  )
  const [rates] = useState(props.data.rates)
  const amount = price(rates, Number(blocks), Number(months))
  const notice = t(
    'Beijing time · 00:00–08:00 {{idle}}/GB · 08:00–24:00 {{peak}}/GB. Billed by bytes sent at the rate when each request starts.',
    {
      idle: formatLocalCurrencyAmount(props.data.rates.off_peak_fen / 100),
      peak: formatLocalCurrencyAmount(props.data.rates.peak_fen / 100),
    }
  )
  const valid =
    Number.isInteger(Number(blocks)) &&
    Number(blocks) > 0 &&
    Number(blocks) <= 1000
  const titles = {
    buy: renew ? t('Renew storage') : t('Buy storage'),
    upload: t('Upload media'),
    save: t('Keep in long-term storage'),
    rename: t('Rename'),
    delete: t('Delete asset'),
    check: t('Verify upload'),
    preview: t('Preview'),
    download: t('Download'),
  }
  const messages = {
    buy: t(
      'Payment is deducted from your wallet. Manual renewal only. Access stops on expiry and files are deleted after 7 days.'
    ),
    upload: t(
      'Upload once and reuse the asset across compatible models on the same provider.'
    ),
    save: t(
      'The asset ID stays the same. The selected plan determines its new expiration date.'
    ),
    rename: a?.filename,
    delete: t(
      'This revokes access immediately and queues the file for deletion. This cannot be undone.'
    ),
    check: t('Check the uploaded file and read its media details.'),
    preview: notice,
    download: notice,
  }
  async function submit() {
    if (busy) return
    setBusy(true)
    try {
      if (d.action === 'buy') {
        await orderSpace(rates, Number(blocks), Number(months), key, renew?.id)
        void getSelf()
          .then((result) => {
            const { auth } = useAuthStore.getState()
            if (
              result.success &&
              auth.user &&
              auth.user.id === result.data?.id
            ) {
              auth.setUser({ ...auth.user, quota: result.data.quota })
            }
          })
          .catch(() => undefined)
      } else if (d.action === 'upload') {
        if (!file || !provider || !available || incompatible) return
        await uploadAsset(file, provider, Number(space))
      } else if (a && d.action === 'check') {
        await inspectAsset(a.id)
      } else if (a) {
        const res = await assetAction(a, d.action, {
          filename: name,
          grant_id: Number(space),
        })
        if (d.action === 'preview' && res.data.url) {
          setURL(res.data.url)
          return
        }
        if (d.action === 'download' && res.data.url) {
          const response = await fetch(res.data.url, {
            cache: 'no-store',
            redirect: 'error',
          })
          if (!response.ok) {
            throw new Error(
              response.status === 402 ? 'media_balance' : 'download'
            )
          }
          const file = await response.blob()
          if (file.size !== a.size) throw new Error('download')
          const href = URL.createObjectURL(file)
          const link = document.createElement('a')
          link.href = href
          link.download = a.filename || a.id
          link.click()
          window.setTimeout(() => URL.revokeObjectURL(href), 30000)
          props.close()
          return
        }
      }
      toast.success(t('Saved successfully'))
      props.close()
    } catch (error) {
      let code = error instanceof Error ? error.message : ''
      if (isAxiosError(error)) code = error.response?.data?.code
      if (code === 'media_price_changed') {
        toast.error(
          t('Prices changed. Review the new prices before confirming.')
        )
        props.close()
      } else if (code === 'asset_model_forbidden') {
        toast.error(t('No compatible models are available in this group.'))
      } else if (code === 'media_capacity') {
        toast.error(
          t('Not enough space. Delete unused assets or select another plan.')
        )
      } else if (code === 'media_balance') {
        toast.error(t('Insufficient balance'))
      } else if (code === 'invalid_asset') {
        toast.error(t('Check the file format, size, duration and expiry.'))
      } else if (code === 'asset_not_found') {
        toast.error(t('Upload not found. Complete the upload first.'))
      } else {
        toast.error(t('Operation failed. Check your connection and try again.'))
      }
    } finally {
      setBusy(false)
      props.refresh()
    }
  }
  const date = new Intl.DateTimeFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language),
    { dateStyle: 'medium', timeZone: 'Asia/Shanghai' }
  )
  if (url && a) {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            props.close()
            props.refresh()
          }
        }}
      >
        <DialogContent className='sm:max-w-2xl'>
          <DialogTitle className='break-all'>{a.filename}</DialogTitle>
          <DialogDescription>{messages.preview}</DialogDescription>
          {a.type === 'video' && (
            <video controls src={url} className='max-h-[62vh] w-full' />
          )}
          {a.type === 'audio' && (
            <audio controls src={url} className='w-full' />
          )}
          {a.type === 'image' && (
            <img
              className='max-h-[62vh] w-full object-contain'
              alt={a.filename}
              src={url}
            />
          )}
        </DialogContent>
      </Dialog>
    )
  }
  const disabled =
    (d.action === 'buy' && !valid) ||
    (d.action === 'upload' && (!file || !available || incompatible)) ||
    (d.action === 'save' && !space) ||
    (d.action === 'rename' && !name.trim())
  return (
    <ConfirmDialog
      open
      title={titles[d.action]}
      desc={messages[d.action] || ''}
      handleConfirm={() => void submit()}
      onOpenChange={(open) => {
        if (!open && !busy) props.close()
      }}
      disabled={disabled}
      destructive={d.action === 'delete'}
      isLoading={busy}
      confirmText={
        d.action === 'buy' && valid
          ? `${t('Pay now')} ${formatLocalCurrencyAmount(amount)}`
          : titles[d.action]
      }
    >
      <div className='grid min-w-0 gap-3 text-sm'>
        {a && d.action !== 'rename' && (
          <div className='bg-muted rounded-lg p-3 break-all'>{a.filename}</div>
        )}
        {d.action === 'buy' && (
          <>
            <label>
              {t('100 GB blocks')}
              <Input
                aria-label={t('100 GB blocks')}
                type='number'
                min={1}
                max={1000}
                disabled={!!renew || busy}
                value={blocks}
                onChange={(e) => setBlocks(e.target.value)}
              />
            </label>
            <CloudSelect
              label={t('Billing period')}
              disabled={busy}
              value={months}
              onChange={setMonths}
              options={[
                {
                  value: '1',
                  label: `${t('Monthly')} · ${formatLocalCurrencyAmount(price(rates, 1, 1))} / 100 GB`,
                },
                {
                  value: '12',
                  label: `${t('Yearly')} · ${formatLocalCurrencyAmount(price(rates, 1, 12))} / 100 GB`,
                },
              ]}
            />
            {valid && (
              <strong>
                {Number(blocks) * 100} GB ·{' '}
                {months === '1' ? t('Monthly') : t('Yearly')} ·{' '}
                {formatLocalCurrencyAmount(amount)}
              </strong>
            )}
            {renew && (
              <small>
                #{renew.id} · {t('Expires')}{' '}
                {date.format(renew.expires_at * 1000)}
              </small>
            )}
          </>
        )}
        {d.action === 'rename' && (
          <Input
            aria-label={t('Filename')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={180}
          />
        )}
        {d.action === 'upload' && (
          <>
            <RadioGroup
              aria-label={t('Storage provider')}
              value={provider ?? null}
              onValueChange={(value) => {
                if (value === 'oss' || value === 'tos') setProvider(value)
              }}
              className='grid-cols-2'
              disabled={busy}
            >
              {(
                [
                  [
                    'oss',
                    t('Alibaba Cloud OSS'),
                    t('Wan, Yike and other models'),
                  ],
                  ['tos', t('Volcengine TOS'), t('Seedance series')],
                ] as const
              ).map(([id, label, hint]) => {
                const enabled = providers.includes(id)
                const fieldId = `${selector}-${id}`
                return (
                  <FieldLabel
                    key={id}
                    htmlFor={fieldId}
                    className={
                      enabled
                        ? 'cursor-pointer'
                        : 'cursor-not-allowed opacity-60'
                    }
                  >
                    <Field orientation='horizontal'>
                      <RadioGroupItem
                        id={fieldId}
                        value={id}
                        disabled={!enabled}
                        aria-labelledby={`${fieldId}-title`}
                        aria-describedby={`${fieldId}-hint`}
                      />
                      <div className='min-w-0'>
                        <span id={`${fieldId}-title`} className='font-medium'>
                          {label}
                        </span>
                        <FieldDescription
                          id={`${fieldId}-hint`}
                          className='mt-1 text-xs'
                        >
                          {enabled ? hint : t('Unavailable')}
                        </FieldDescription>
                      </div>
                    </Field>
                  </FieldLabel>
                )
              })}
            </RadioGroup>
            {!available && (
              <p role='alert'>
                {t('No compatible models are available in this group.')}
              </p>
            )}
            <Input
              aria-label={t('Choose file')}
              type='file'
              disabled={!available || busy}
              accept={[...Object.keys(mediaTypes), 'audio/x-wav']
                .filter((m) => provider === 'oss' || m !== 'video/webm')
                .join(',')}
              onChange={(e) => setFile(e.target.files?.[0])}
            />
            {incompatible && (
              <p role='alert' className='text-destructive'>
                {t(
                  'For WebM, choose Alibaba Cloud OSS or convert the file to MP4 or MOV.'
                )}
              </p>
            )}
            <small className='text-muted-foreground'>
              {provider === 'oss'
                ? t(
                    'JPEG, PNG, WebP ≤ 30 MB · MP4, MOV, WebM ≤ 50 MiB · MP3, PCM WAV ≤ 15 MB'
                  )
                : t(
                    'JPEG, PNG, WebP ≤ 30 MB · MP4, MOV ≤ 50 MiB · MP3, PCM WAV ≤ 15 MB'
                  )}
            </small>
          </>
        )}
        {(d.action === 'upload' || d.action === 'save') && (
          <CloudSelect
            label={t('Storage')}
            value={space}
            onChange={setSpace}
            options={[
              ...(d.action === 'upload'
                ? [{ value: '0', label: `${t('Temporary storage')} · 24 h` }]
                : []),
              ...active.map((g) => ({
                value: String(g.id),
                label: `#${g.id} · ${g.blocks * 100} GB · ${date.format(
                  g.expires_at * 1000
                )}`,
              })),
            ]}
          />
        )}
      </div>
    </ConfirmDialog>
  )
}
