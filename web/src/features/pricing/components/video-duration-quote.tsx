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
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mediaFormat } from '@/features/chaoxinyun/formats'

import { splitBillingExprAndRequestRules } from '../lib/billing-expr'
import {
  formatTaskUsageUnitPrice,
  type DynamicPriceOptions,
} from '../lib/dynamic-price'
import {
  evaluateTaskVisualConfig,
  tryParseTaskVisualConfig,
} from '../lib/task-expr'
import type { PricingModel } from '../types'

type Props = {
  model: Pick<
    PricingModel,
    'model_name' | 'billing_expr' | 'billing_usage_schema'
  >
  resolution?: string
  options: DynamicPriceOptions
}

export function VideoDurationQuote({ model, resolution, options }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const [input, setInput] = useState('0')
  const [output, setOutput] = useState('5')
  const [hdr, setHdr] = useState(false)
  const [file, setFile] = useState<File>()
  const [failed, setFailed] = useState(false)

  // Read only the local container metadata. Never submit a file or trust it for settlement.
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    const finish = () => {
      const seconds = video.duration
      const valid =
        Number.isFinite(seconds) && seconds > 0 && video.videoWidth > 0
      if (valid) setInput(String(Number(seconds.toFixed(6))))
      setFailed(!valid)
      setFile(undefined)
    }
    const fail = () => {
      setFailed(true)
      setFile(undefined)
    }
    const timer = window.setTimeout(fail, 15000)
    video.addEventListener('loadedmetadata', finish)
    video.addEventListener('error', fail)
    video.src = url
    return () => {
      window.clearTimeout(timer)
      video.removeEventListener('loadedmetadata', finish)
      video.removeEventListener('error', fail)
      video.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [file])

  const spec = mediaFormat(model.model_name)
  const schema = model.billing_usage_schema
  if (
    !spec?.seconds ||
    !resolution ||
    !spec.levels.includes(resolution) ||
    schema?.input_seconds?.unit !== 'second' ||
    schema.seconds?.unit !== 'second'
  ) {
    return null
  }
  const { billingExpr, requestRuleExpr } = splitBillingExprAndRequestRules(
    model.billing_expr ?? ''
  )
  const config = tryParseTaskVisualConfig(billingExpr, schema)
  if (
    requestRuleExpr ||
    !config ||
    config.tiers.some(
      (tier) =>
        tier.conditions.some((c) => c.field !== 'resolution') ||
        tier.constant !== 0 ||
        !tier.unitPrices.input_seconds ||
        !tier.unitPrices.seconds ||
        Object.keys(tier.unitPrices).some(
          (k) => k !== 'seconds' && k !== 'input_seconds'
        )
    )
  ) {
    return null
  }
  const supportsHdr =
    resolution === '4K' && schema.resolution?.enum?.includes('4K HDR')
  const level = supportsHdr && hdr ? '4K HDR' : resolution
  if (schema.resolution?.enum && !schema.resolution.enum.includes(level)) {
    return null
  }
  const [min, max] = spec.seconds
  const limit = model.model_name.startsWith('happywan') ? 45 : 15
  const source = Number(input)
  const target = Number(output)
  const inputOk = input !== '' && source >= 0 && source <= limit
  const outputOk = Number.isInteger(target) && target >= min && target <= max
  const quote =
    inputOk && outputOk && !file
      ? evaluateTaskVisualConfig(
          config,
          { input_seconds: source, seconds: target, resolution: level },
          schema
        )
      : null
  const price = (amount: number) => formatTaskUsageUnitPrice(amount, options)
  return (
    <div className='space-y-3 border-t p-4 text-sm'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <strong>
          {t('Video cost estimate')} · {level}
        </strong>
        {supportsHdr && (
          <Label>
            <Checkbox
              checked={hdr}
              onCheckedChange={(v) => setHdr(v === true)}
            />{' '}
            HDR
          </Label>
        )}
      </div>
      <div className='grid min-w-0 items-end gap-3 sm:grid-cols-2'>
        <div className='min-w-0 space-y-2 sm:col-span-2'>
          <Label htmlFor={`${id}-video`}>
            {t('Read duration from a local video')}
          </Label>
          <Input
            type='file'
            id={`${id}-video`}
            accept='video/*'
            className='min-w-0 truncate'
            onChange={(e) => {
              const picked = e.currentTarget.files?.[0]
              if (!picked) return
              setFailed(false)
              setInput('')
              setFile(picked)
              e.currentTarget.value = ''
            }}
          />
          {failed && (
            <p className='text-destructive text-xs' role='alert'>
              {t('Could not read this video. Enter its duration manually.')}
            </p>
          )}
        </div>
        <div className='space-y-2'>
          <Label htmlFor={`${id}-in`}>
            {t('Total input (seconds)')} · 0–{limit}
          </Label>
          <Input
            id={`${id}-in`}
            type='number'
            step='any'
            min={0}
            max={limit}
            value={input}
            aria-invalid={!inputOk && !file}
            onChange={(e) => {
              setFile(undefined)
              setFailed(false)
              setInput(e.target.value)
            }}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor={`${id}-out`}>
            {t('Output (seconds)')} · {min}–{max}
          </Label>
          <Input
            id={`${id}-out`}
            type='number'
            step={1}
            min={min}
            max={max}
            value={output}
            aria-invalid={!outputOk}
            onChange={(e) => setOutput(e.target.value)}
          />
        </div>
      </div>
      <div
        className='bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 tabular-nums'
        aria-live='polite'
      >
        <span>
          {quote ? (
            <>
              {source} s × {price(quote.tier.unitPrices.input_seconds)} +{' '}
              {target} s × {price(quote.tier.unitPrices.seconds)}
            </>
          ) : (
            t('Estimated cost')
          )}
        </span>
        <strong className='text-primary text-base'>
          {quote ? price(quote.total) : '—'}
        </strong>
      </div>
      <p className='text-muted-foreground text-xs leading-relaxed'>
        {t(
          'The video stays on your device. Estimate for one output. Final charges depend on settled usage.'
        )}
      </p>
    </div>
  )
}
