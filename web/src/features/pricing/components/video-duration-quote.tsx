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
import { ShieldCheck } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mediaFormat } from '@/features/chaoxinyun/formats'

import { splitBillingExprAndRequestRules } from '../lib/billing-expr'
import { evaluateBillingExpression } from '../lib/billing-expression/runtime'
import {
  formatTaskUsageUnitPrice,
  type DynamicPriceOptions,
} from '../lib/dynamic-price'
import type { PricingModel } from '../types'

type Props = {
  model: Pick<
    PricingModel,
    'model_name' | 'billing_expr' | 'billing_usage_schema'
  >
  resolution?: string
  options: DynamicPriceOptions
}

const SEEDANCE_PIXELS_16_9: Record<string, [number, number]> = {
  '480P': [854, 480],
  '720P': [1280, 720],
  '1080P': [1920, 1080],
  '4K': [3840, 2160],
}

function estimateSeedanceTokens(level: string, totalSeconds: number): number {
  const dims =
    SEEDANCE_PIXELS_16_9[level.toUpperCase()] ?? SEEDANCE_PIXELS_16_9['720P']
  const tokensPerSec = (dims[0] * dims[1] * 24) / 1024
  return Math.round(tokensPerSec * totalSeconds)
}

export function VideoDurationQuote({ model, resolution, options }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const [input, setInput] = useState('0')
  const [output, setOutput] = useState('5')
  const [imageCount, setImageCount] = useState('1')
  const [inputImages, setInputImages] = useState('0')
  const [hasVideoRef, setHasVideoRef] = useState(false)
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
  if (!spec || !schema || !model.billing_expr) {
    return null
  }
  const activeResolution =
    resolution && spec.levels.includes(resolution)
      ? resolution
      : spec.defaultResolution
  const { billingExpr } = splitBillingExprAndRequestRules(model.billing_expr)
  if (!billingExpr) return null

  const lowerId = model.model_name.toLowerCase()
  const supportsHdr =
    activeResolution === '4K' && schema.resolution?.enum?.includes('4K HDR')
  const level = supportsHdr && hdr ? '4K HDR' : activeResolution
  if (schema.resolution?.enum && !schema.resolution.enum.includes(level)) {
    return null
  }

  const price = (amount: number) => formatTaskUsageUnitPrice(amount, options)

  const safetyStrip = (
    <div className='text-muted-foreground flex items-start gap-2 rounded-md border border-dashed px-2.5 py-2 text-xs leading-relaxed'>
      <ShieldCheck className='text-primary mt-0.5 size-3.5 shrink-0' />
      <span>
        {t(
          'Billing safety: unsupported specs are blocked before deduction (¥0 charged); failed tasks auto-refund 100%; completed tasks settle by actual usage.'
        )}
      </span>
    </div>
  )

  // Shape 1: Image generation models (qwen-image-*, wan2.7-image)
  if (!spec.seconds && schema.image_count?.unit === 'count') {
    const maxImages = Math.max(1, spec.maxOutputs || 4)
    const maxRefImages = lowerId === 'qwen-image-3.0' ? 5 : 4
    const hasInputImageRate = schema.input_images?.unit === 'count'
    const outImgs = Number(imageCount)
    const inImgs = Number(inputImages)
    const outOk =
      Number.isInteger(outImgs) && outImgs >= 1 && outImgs <= maxImages
    const inOk =
      !hasInputImageRate ||
      (Number.isInteger(inImgs) && inImgs >= 0 && inImgs <= maxRefImages)

    let totalCost: number | null = null
    if (outOk && inOk) {
      const evaluated = evaluateBillingExpression(billingExpr, {
        usage: {
          image_count: outImgs,
          input_images: hasInputImageRate ? inImgs : 0,
          resolution: level,
        },
      })
      if (evaluated.status === 'success') {
        totalCost = evaluated.cost
      }
    }

    return (
      <div className='space-y-3 border-t p-4 text-sm'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <strong>
            {t('Image cost estimate')} · {level}
          </strong>
        </div>
        <div className='grid min-w-0 items-end gap-3 sm:grid-cols-2'>
          <div className='space-y-2'>
            <Label htmlFor={`${id}-img-out`}>
              {t('Output images')} · 1–{maxImages}
            </Label>
            <Input
              id={`${id}-img-out`}
              type='number'
              step={1}
              min={1}
              max={maxImages}
              value={imageCount}
              aria-invalid={!outOk}
              onChange={(e) => setImageCount(e.target.value)}
            />
          </div>
          {hasInputImageRate && (
            <div className='space-y-2'>
              <Label htmlFor={`${id}-img-in`}>
                {t('Reference images')} · 0–{maxRefImages}
              </Label>
              <Input
                id={`${id}-img-in`}
                type='number'
                step={1}
                min={0}
                max={maxRefImages}
                value={inputImages}
                aria-invalid={!inOk}
                onChange={(e) => setInputImages(e.target.value)}
              />
            </div>
          )}
        </div>
        <div
          className='bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 tabular-nums'
          aria-live='polite'
        >
          <span>
            {totalCost !== null && outImgs > 0
              ? `${outImgs} ${t('images')} · ≈ ${price(totalCost / outImgs)} / ${t('image')}`
              : t('Estimated cost')}
          </span>
          <strong className='text-primary text-base'>
            {totalCost !== null ? price(totalCost) : '—'}
          </strong>
        </div>
        {safetyStrip}
      </div>
    )
  }

  if (!spec.seconds) return null
  const [min, max] = spec.seconds
  const limit = lowerId.startsWith('happywan') ? 45 : 15
  const source = Number(input)
  const target = Number(output)
  const outputOk = Number.isInteger(target) && target >= min && target <= max

  // Shape 2: Seedance video-token models (convert pixel tokens straight into plain RMB!)
  if (schema.tokens?.unit === 'token' && lowerId.includes('seedance')) {
    const inputOk = input !== '' && source >= 0 && source <= limit
    const estTokens =
      inputOk && outputOk && !file
        ? estimateSeedanceTokens(level, target + source)
        : null
    let totalCost: number | null = null
    if (estTokens !== null) {
      const evaluated = evaluateBillingExpression(billingExpr, {
        usage: {
          tokens: estTokens,
          resolution: level,
          video_input: source > 0,
        },
      })
      if (evaluated.status === 'success') {
        totalCost = evaluated.cost
      }
    }

    return (
      <div className='space-y-3 border-t p-4 text-sm'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <strong>
            {t('Video cost estimate')} · {level}
          </strong>
          <span className='text-muted-foreground text-xs'>
            {t('Auto-converted from 16:9 24fps video tokens to RMB')}
          </span>
        </div>
        <div className='grid min-w-0 items-end gap-3 sm:grid-cols-2'>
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
              aria-invalid={!inputOk}
              onChange={(e) => setInput(e.target.value)}
            />
          </div>
        </div>
        <div
          className='bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 tabular-nums'
          aria-live='polite'
        >
          <div className='space-y-0.5'>
            <div>
              {totalCost !== null && estTokens !== null
                ? `${target} s${source > 0 ? ` + ${source} s` : ''} · ≈ ${estTokens.toLocaleString()} tokens`
                : t('Estimated cost')}
            </div>
            {totalCost !== null && target > 0 && (
              <div className='text-muted-foreground text-xs'>
                ≈ {price(totalCost / target)} / {t('sec')}
              </div>
            )}
          </div>
          <strong className='text-primary text-base'>
            {totalCost !== null ? price(totalCost) : '—'}
          </strong>
        </div>
        {safetyStrip}
      </div>
    )
  }

  // Shape 3: Duration-billed video models (HappyWan, Wan 3.0, Wan 2.7, HappyHorse, Seedance 2.0 Lite, MiniMax H3)
  if (schema.seconds?.unit !== 'second') {
    return null
  }
  const hasInputSeconds = schema.input_seconds?.unit === 'second'
  const hasExcessImages = schema.input_images?.unit === 'count'
  const hasVideoBoolOnly = !hasInputSeconds && Boolean(schema.video_input)
  const isMiniMaxH3 = lowerId === 'minimax-h3' || lowerId === 'minimax-h3-fast'
  const isH3FastCap = lowerId === 'minimax-h3-fast' && target === 15
  const billableOutputSeconds = isH3FastCap ? 14 : target

  const inputOk =
    !hasInputSeconds || (input !== '' && source >= 0 && source <= limit)
  const rawRefImgs = Number(inputImages)
  const refImgOk =
    !hasExcessImages ||
    (Number.isInteger(rawRefImgs) && rawRefImgs >= 0 && rawRefImgs <= 9)
  const billableInputImages = isMiniMaxH3
    ? Math.max(0, rawRefImgs - 5)
    : rawRefImgs

  let totalCost: number | null = null
  let inputUnitCost: number | null = null
  let outputUnitCost: number | null = null

  if (inputOk && outputOk && refImgOk && !file) {
    const baseUsage = {
      seconds: billableOutputSeconds,
      input_seconds: hasInputSeconds ? source : 0,
      input_images: hasExcessImages ? billableInputImages : 0,
      resolution: level,
      video_input: hasInputSeconds ? source > 0 : hasVideoRef,
    }
    const evaluated = evaluateBillingExpression(billingExpr, {
      usage: baseUsage,
    })
    if (evaluated.status === 'success') {
      totalCost = evaluated.cost
      const oneOut = evaluateBillingExpression(billingExpr, {
        usage: {
          ...baseUsage,
          seconds: 1,
          input_seconds: 0,
          input_images: 0,
        },
      })
      if (oneOut.status === 'success') outputUnitCost = oneOut.cost
      if (hasInputSeconds) {
        const oneIn = evaluateBillingExpression(billingExpr, {
          usage: {
            ...baseUsage,
            seconds: 0,
            input_seconds: 1,
            input_images: 0,
            video_input: true,
          },
        })
        if (oneIn.status === 'success') inputUnitCost = oneIn.cost
      }
    }
  }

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
        {hasVideoBoolOnly && (
          <Label className='text-xs font-normal'>
            <Checkbox
              checked={hasVideoRef}
              onCheckedChange={(v) => setHasVideoRef(v === true)}
            />{' '}
            {t('With reference video')}
          </Label>
        )}
      </div>
      <div className='grid min-w-0 items-end gap-3 sm:grid-cols-2'>
        {hasInputSeconds && (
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
        )}
        {hasInputSeconds && (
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
        )}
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
        {hasExcessImages && (
          <div className='space-y-2 sm:col-span-2'>
            <Label htmlFor={`${id}-ref-imgs`}>
              {t('Reference images')} · 0–9{' '}
              {isMiniMaxH3 && (
                <span className='text-muted-foreground font-normal'>
                  ({t('first 5 free')})
                </span>
              )}
            </Label>
            <Input
              id={`${id}-ref-imgs`}
              type='number'
              step={1}
              min={0}
              max={9}
              value={inputImages}
              aria-invalid={!refImgOk}
              onChange={(e) => setInputImages(e.target.value)}
            />
          </div>
        )}
      </div>
      <div
        className='bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 tabular-nums'
        aria-live='polite'
      >
        <span>
          {totalCost !== null && outputUnitCost !== null ? (
            <>
              {hasInputSeconds && inputUnitCost !== null && (
                <>
                  {source} s × {price(inputUnitCost)} +{' '}
                </>
              )}
              {billableOutputSeconds} s × {price(outputUnitCost)}
              {isH3FastCap && ` (${t('15s billed as 14s')})`}
            </>
          ) : (
            t('Estimated cost')
          )}
        </span>
        <strong className='text-primary text-base'>
          {totalCost !== null ? price(totalCost) : '—'}
        </strong>
      </div>
      {hasInputSeconds && (
        <p className='text-muted-foreground text-xs leading-relaxed'>
          {t(
            'The video stays on your device. Estimate for one output. Final charges depend on settled usage.'
          )}
        </p>
      )}
      {safetyStrip}
    </div>
  )
}
