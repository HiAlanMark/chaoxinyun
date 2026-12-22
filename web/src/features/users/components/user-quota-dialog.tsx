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
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { formatLogQuota, parseQuotaFromDollars } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import { adjustUserQuota } from '../api'
import type { QuotaAdjustMode } from '../types'

interface UserQuotaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: number
  username: string
  currentQuota: number
  onSuccess: () => void
}

export function UserQuotaDialog(props: UserQuotaDialogProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<QuotaAdjustMode>('add')
  const [amount, setAmount] = useState('')
  const [loading, setLoading] = useState(false)

  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'

  const inputId = useId()
  const [initialQuota] = useState(props.currentQuota)
  const amountValue = Number(amount)
  const value = parseQuotaFromDollars(amountValue)
  const balance =
    mode === 'override'
      ? value
      : initialQuota + (mode === 'add' ? value : -value)
  const valid =
    amount.trim() !== '' &&
    Number.isFinite(amountValue) &&
    amountValue >= 0 &&
    Number.isSafeInteger(value) &&
    Number.isSafeInteger(balance) &&
    (value > 0 || (mode === 'override' && amountValue === 0)) &&
    (!tokensOnly || Number.isInteger(amountValue))

  const handleConfirm = async () => {
    if (loading || !valid) return
    setLoading(true)
    try {
      const result = await adjustUserQuota({
        id: props.userId,
        action: 'add_quota',
        mode,
        value,
        expected_quota: initialQuota,
      })
      if (result.success) {
        toast.success(t('Quota adjusted successfully'))
        setAmount('')
        setMode('add')
        props.onOpenChange(false)
        props.onSuccess()
      } else {
        handleServerError(result, t('Failed to adjust quota'))
      }
    } catch (e: unknown) {
      handleServerError(e, t('Failed to adjust quota'))
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    setAmount('')
    setMode('add')
    props.onOpenChange(false)
  }

  const placeholder = tokensOnly
    ? t('Enter amount in tokens')
    : t('Enter amount in {{currency}}', { currency: currencyLabel })

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!loading) props.onOpenChange(next)
      }}
      title={t('Adjust balance')}
      description={
        <span className='break-all'>
          {props.username} · ID {props.userId}
        </span>
      }
      contentClassName='sm:max-w-md'
      contentHeight='auto'
      bodyClassName='space-y-4'
      footer={
        <>
          <Button variant='outline' onClick={handleCancel} disabled={loading}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={loading || !valid}>
            {loading ? t('Processing...') : t('Confirm changes')}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <div
          aria-live='polite'
          className='bg-muted/50 flex flex-wrap justify-between gap-3 rounded-lg border p-4 tabular-nums'
        >
          <div>
            <div className='text-muted-foreground mb-1 text-xs'>
              {t('Current Balance')}
            </div>
            <strong>{formatLogQuota(initialQuota)}</strong>
          </div>
          <div>
            <div className='text-muted-foreground mb-1 text-xs'>
              {t('Balance after adjustment')}
            </div>
            <strong
              className={balance < 0 ? 'text-destructive' : 'text-primary'}
            >
              {valid ? formatLogQuota(balance) : '—'}
            </strong>
          </div>
        </div>

        <div className='space-y-2'>
          <div
            role='group'
            aria-label={t('Mode')}
            className='grid grid-cols-3 gap-1'
          >
            {(['add', 'subtract', 'override'] as const).map((m) => (
              <Button
                key={m}
                type='button'
                aria-pressed={m === mode}
                disabled={loading}
                variant='outline'
                size='sm'
                className={cn(
                  mode === m &&
                    'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground'
                )}
                onClick={() => {
                  setMode(m)
                  setAmount('')
                }}
              >
                {m === 'add' && t('Add')}
                {m === 'subtract' && t('Subtract')}
                {m === 'override' && t('Set balance')}
              </Button>
            ))}
          </div>
        </div>

        <div className='space-y-2'>
          <Label htmlFor={inputId}>
            {t('Amount')} ({currencyLabel})
          </Label>
          <Input
            type='number'
            id={inputId}
            disabled={loading}
            step={tokensOnly ? 1 : 0.000001}
            min={0}
            placeholder={placeholder}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!!amount && !valid}
          />
        </div>
      </div>
    </Dialog>
  )
}
