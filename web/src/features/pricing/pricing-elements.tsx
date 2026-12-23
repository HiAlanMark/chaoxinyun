import {
  ArrowRight,
  Calculator,
  Coins,
  Layers,
  ReceiptText,
} from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { CopyButton } from '@/components/copy-button'
import { catalog } from '@/features/chaoxinyun/catalog'
import { Navigation, SiteFooter } from '@/features/chaoxinyun/navigation'
import { PageHeader } from '@/features/chaoxinyun/page-header'
import { getLobeIcon } from '@/lib/lobe-icon'

import { FILTER_ALL } from './constants'
import {
  billingKind,
  displayAmount,
  estimate,
  getRates,
  viewerRatio,
  type DisplayOptions,
} from './lib/estimate'
import type { PricingModel, PriceType } from './types'

export function PricingFrame({ children }: { children: ReactNode }) {
  return (
    <div className='cx-root cx-page-pricing'>
      <Navigation page='pricing' pricing />
      <main>{children}</main>
      <SiteFooter />
    </div>
  )
}
export function PricingBanner() {
  const { t } = useTranslation()
  return (
    <PageHeader
      title={t('Model pricing')}
      summary={t(
        'Compare model rates for your group and estimate usage costs.'
      )}
      primary={{ href: '#estimate', label: t('Cost calculator') }}
      secondary={{ href: '/guide/billing', label: t('Billing guide') }}
      art={
        <div className='cx-price-art' aria-hidden='true'>
          <div className='cx-price-glow' />
          <div className='cx-price-layers'>
            <i />
            <i />
            <i />
            <i />
          </div>
          <span>
            <Coins size={52} strokeWidth={1.45} />
          </span>
          <span>
            <ReceiptText size={34} strokeWidth={1.45} />
          </span>
        </div>
      }
    />
  )
}
export function SelectField({
  label,
  value,
  all,
  options,
  onChange,
}: {
  label: string
  value: string
  all?: string
  options: string[] | Record<string, string>
  onChange: (s: string) => void
}) {
  const entries = Array.isArray(options)
    ? options.map((s) => [s, s])
    : Object.entries(options)
  return (
    <CloudSelect
      className='cx-price-select'
      label={label}
      value={value}
      onChange={onChange}
      options={[
        ...(all ? [{ value: FILTER_ALL, label: all }] : []),
        ...(value !== FILTER_ALL && !entries.some(([id]) => id === value)
          ? [{ value, label: value }]
          : []),
        ...entries.map(([id, name]) => ({ value: id, label: name })),
      ]}
    />
  )
}
export function ModelLabel({
  model,
  href,
  subtitle,
}: {
  model: PricingModel
  href?: string
  subtitle?: string
}) {
  const { t } = useTranslation()
  const entry = useMemo(() => catalog([model])[0], [model])
  return (
    <div className='cx-cost-model'>
      <span>{getLobeIcon(entry.logo, 32) || <Layers size={29} />}</span>
      <div>
        <div>
          {href ? (
            <a href={href}>{model.model_name}</a>
          ) : (
            <h1>{model.model_name}</h1>
          )}
          <CopyButton
            value={model.model_name}
            tooltip={t('Copy model ID')}
            className='cx-copy'
            iconClassName='size-3.5'
          />
        </div>
        <small>
          {subtitle ??
            [
              entry.brand || t('Custom channel'),
              model.supported_endpoint_types?.join(' / '),
            ]
              .filter(Boolean)
              .join(' · ')}
        </small>
      </div>
    </div>
  )
}
function numberOrInvalid(raw: string) {
  if (!/^\d+$/.test(raw)) return Number.NaN
  const v = Number(raw)
  return v <= 1_000_000_000_000 ? v : Number.NaN
}
function CountInput({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (s: string) => void
  label: string
}) {
  return (
    <label className='cx-cost-number'>
      <span>{label}</span>
      <input
        type='text'
        inputMode='numeric'
        autoComplete='off'
        maxLength={13}
        aria-invalid={Number.isNaN(numberOrInvalid(value))}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export function PricingGroup({ group }: { group: string }) {
  const { t } = useTranslation()
  if (group === 'default') return <span>{t('Default user group')}</span>
  return (
    <span>
      {t('Billing group')} · {group}
    </span>
  )
}
export function CalculatorPanel({
  models,
  options,
  selected,
  select,
  details,
  searchSuffix = '',
}: {
  models: PricingModel[]
  options: DisplayOptions
  selected: string
  select?: (s: string) => void
  details?: boolean
  searchSuffix?: string
}) {
  const { t } = useTranslation()
  const [input, setInput] = useState('1000000')
  const [output, setOutput] = useState('250000')
  const [requests, setRequests] = useState('100')
  const model = models.find((m) => m.model_name === selected) ?? models[0]
  const mode = model ? billingKind(model) : 'variable'
  const rates = model && getRates(model, options)
  const needsChannel =
    model?.channels &&
    model.channels.length > 1 &&
    model.channels.some((o) => o.configured)
  const estimateHelp =
    mode === 'token'
      ? t(
          'Enter actual token counts. Cache, audio, image and other special rates are excluded.'
        )
      : t('The estimate uses the selected rate per request.')
  const value =
    model &&
    estimate(model, options, {
      input: numberOrInvalid(input),
      output: numberOrInvalid(output),
      requests: numberOrInvalid(requests),
    })
  const variable =
    model && mode === 'variable' && viewerRatio(model, options.group) !== null
  return (
    <section
      className='cx-cost-calc'
      id='estimate'
      aria-label={t('Cost calculator')}
    >
      <div className='cx-cost-heading'>
        <h2>
          <Calculator size={22} />
          {t('Cost calculator')}
        </h2>
        <a href='/guide/billing'>
          {t('How costs are calculated')}
          <ArrowRight size={15} />
        </a>
      </div>
      {!model ? (
        <div className='cx-pricing-empty'>
          {t('No available models to estimate.')}
        </div>
      ) : (
        <div className='cx-cost-calculator'>
          <div>
            <div className='cx-cost-fields'>
              {!details && select && (
                <div>
                  <span>{t('Model')}</span>
                  <SelectField
                    label={t('Select a model')}
                    value={model.model_name}
                    options={models.map((m) => m.model_name)}
                    onChange={select}
                  />
                </div>
              )}
              {rates && mode === 'token' && (
                <>
                  <CountInput
                    label={t('Input tokens')}
                    value={input}
                    onChange={setInput}
                  />
                  <CountInput
                    label={t('Output tokens')}
                    value={output}
                    onChange={setOutput}
                  />
                </>
              )}
              {rates && mode === 'request' && (
                <CountInput
                  label={t('Requests')}
                  value={requests}
                  onChange={setRequests}
                />
              )}
            </div>
            <p>
              {rates && estimateHelp}
              {variable &&
                t('See model details for variable pricing and billing rules.')}
              {needsChannel && t('Select a channel to see your price.')}
              {!needsChannel &&
                !rates &&
                !variable &&
                t('No price available for this group.')}
            </p>
          </div>
          <div className='cx-cost-result' aria-live='polite'>
            <span>{t('Estimated cost')}</span>
            {rates && <output>{displayAmount(value)}</output>}
            {rates && value === null && (
              <small role='alert'>
                {t('Enter whole numbers from 0 to 1 trillion.')}
              </small>
            )}
            {rates && value !== null && (
              <small>
                <PricingGroup group={options.group} /> ·{' '}
                {options.recharge
                  ? t('Recharge equivalent')
                  : t('Standard price')}
              </small>
            )}
            {(variable || needsChannel) && (
              <a
                href={
                  details
                    ? '#model-pricing'
                    : `/pricing/${encodeURIComponent(model.model_name)}${searchSuffix}${needsChannel ? '#channel-prices' : ''}`
                }
              >
                {needsChannel ? t('Choose a channel') : t('View billing rules')}
                <ArrowRight size={15} />
              </a>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
export function UnitSwitch({
  options,
  onUnit,
  onRecharge,
}: {
  options: DisplayOptions
  onUnit?: (v: 'M' | 'K') => void
  onRecharge: (v: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <div className='cx-cost-units'>
      <div role='group' aria-label={t('Price display')}>
        <button
          type='button'
          aria-pressed={!options.recharge}
          onClick={() => onRecharge(false)}
        >
          {t('Standard price')}
        </button>
        <button
          type='button'
          aria-pressed={options.recharge}
          onClick={() => onRecharge(true)}
        >
          {t('Recharge equivalent')}
        </button>
      </div>
      {onUnit && (
        <div role='group' aria-label={t('Token unit')}>
          {(['M', 'K'] as const).map((v) => (
            <button
              type='button'
              key={v}
              onClick={() => onUnit(v)}
              aria-pressed={options.unit === v}
            >
              1{v}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function RateCell({
  model,
  options,
  side,
}: {
  model: PricingModel
  options: DisplayOptions
  side: PriceType | 'request'
}) {
  const { t } = useTranslation()
  const rate = getRates(model, options)
  if (!rate) return <span>—</span>
  if (side === 'request' && rate.perRequest !== undefined) {
    return (
      <span>
        {displayAmount(rate.perRequest)} <small>/ {t('request')}</small>
      </span>
    )
  }
  if (side === 'request' || rate.perRequest !== undefined) return <span>—</span>
  return (
    <span>
      {displayAmount(rate.tokenPrice(side) / (options.unit === 'M' ? 1 : 1000))}
      <small> / 1{options.unit} Tokens</small>
    </span>
  )
}
