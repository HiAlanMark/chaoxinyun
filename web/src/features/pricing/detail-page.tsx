import { useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowLeft,
  BookOpen,
  KeyRound,
  ArrowDownLeft,
  ArrowUpRight,
  ReceiptText,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { catalog } from '@/features/chaoxinyun/catalog'
import { MediaSpecs } from '@/features/chaoxinyun/media-formats'

import {
  GroupPricingSection,
  ModelBackendQuickStats,
  ModelBackendSignalsSection,
} from './components/model-details'
import { ModelDetailsApi } from './components/model-details-api'
import { ModelDetailsPerformance } from './components/model-details-performance'
import { usePricingData } from './hooks/use-pricing-data'
import { hasDynamicTokenPrices } from './lib/dynamic-price'
import {
  getRates,
  viewerRatio,
  billingKind,
  type DisplayOptions,
} from './lib/estimate'
import {
  CalculatorPanel,
  ModelLabel,
  PricingFrame,
  PricingGroup,
  RateCell,
  UnitSwitch,
} from './pricing-elements'
import type { PricingModel, PriceType } from './types'

export function PublicModelDetails() {
  const { t } = useTranslation()
  const { modelId } = useParams({ from: '/pricing/$modelId/' })
  const search = useSearch({ from: '/pricing/$modelId/' })
  const data = usePricingData()
  const model = data.models.find((m) => m.model_name === modelId)
  const item = model ? catalog([model])[0] : null
  const [unit, setUnit] = useState<'K' | 'M'>(search.tokenUnit ?? 'M')
  const [recharge, changeRecharge] = useState(search.rechargePrice ?? false)
  const [selection, selectFormat] = useState<{ id: string; level: string }>()
  const resolution = selection?.id === modelId ? selection.level : undefined
  const group = data.pricingGroup
  const options: DisplayOptions = {
    unit,
    group,
    recharge,
    rate: data.priceRate,
    exchange: data.usdExchangeRate,
  }
  const params = new URLSearchParams(window.location.search)
  params.delete('group')
  const source = params.size ? `?${params}` : ''
  const back = (
    <a href={`/pricing${source}`} className='cx-cost-back'>
      <ArrowLeft size={16} />
      {t('Back to pricing')}
    </a>
  )
  if (!model || !item) {
    let message = t('Model not found')
    if (data.isLoading) message = t('Loading model prices…')
    else if (data.error) message = t('Could not load model prices.')
    return (
      <PricingFrame>
        <div className='cx-container cx-cost-main'>
          <div className='cx-price-table cx-pricing-empty' role='status'>
            {message}
            {data.error && (
              <button type='button' onClick={() => void data.refetch()}>
                {t('Retry')}
              </button>
            )}
            {back}
          </div>
        </div>
      </PricingFrame>
    )
  }
  const summary =
    model.description || (item.hint ? t(item.hint) : model.vendor_description)
  const kind = billingKind(model)
  let guide = '/guide/api'
  if (item.kind === 'video') guide = '/guide/videos'
  if (item.kind === 'image') guide = '/guide/images'
  const ratio = viewerRatio(model, group)
  const rates = getRates(model, options)
  const variable = kind === 'variable' && ratio !== null
  const showTokenUnits =
    kind === 'token' || (variable && hasDynamicTokenPrices(model))
  const scoped = { ...model, enable_groups: ratio === null ? [] : [group] }
  return (
    <PricingFrame>
      <header className='cx-page-header cx-cost-detail'>
        <div className='cx-container'>
          {back}
          <div className='cx-model-intro'>
            <ModelLabel model={model} />
            <div className='cx-page-actions'>
              <a href='/keys'>
                <KeyRound size={17} />
                {t('Create an API key')}
              </a>
              <a href={guide}>
                <BookOpen size={17} />
                {t('API reference')}
              </a>
            </div>
          </div>
          {summary && <p>{summary}</p>}
        </div>
      </header>
      <div className='cx-container cx-cost-main'>
        <MediaSpecs
          id={modelId}
          resolution={resolution}
          onSelect={(level) => selectFormat({ id: modelId, level })}
        />
        <div className='cx-model-quote'>
          <section
            className='cx-price-table'
            id='model-pricing'
            aria-label={t('Model pricing')}
          >
            <div className='cx-cost-heading'>
              <h2>
                {t('Model pricing')}{' '}
                <small>
                  <PricingGroup group={group} />
                </small>
              </h2>
              {(rates || variable) && (
                <UnitSwitch
                  options={options}
                  onUnit={showTokenUnits ? setUnit : undefined}
                  onRecharge={changeRecharge}
                />
              )}
            </div>
            {rates && <ModelPrices model={model} options={options} />}
            {variable && (
              <GroupPricingSection
                hideTitle
                viewerPricing
                model={scoped}
                groupRatio={{ [group]: ratio }}
                usableGroup={{ [group]: { desc: group, ratio } }}
                autoGroups={[]}
                priceRate={options.rate}
                usdExchangeRate={options.exchange}
                tokenUnit={unit}
                showRechargePrice={recharge}
              />
            )}
            {!rates && !variable && (
              <p role='status'>{t('No price available for this group.')}</p>
            )}
          </section>
          {rates && (
            <CalculatorPanel
              models={[model]}
              selected={modelId}
              options={options}
              details
            />
          )}
        </div>
        <section className='cx-price-table cx-cost-breakdown'>
          <Tabs defaultValue='overview' key={modelId}>
            <TabsList aria-label={t('Model details')}>
              <TabsTrigger value='overview'>{t('Model details')}</TabsTrigger>
              <TabsTrigger value='api'>{t('API')}</TabsTrigger>
              <TabsTrigger value='performance'>{t('Performance')}</TabsTrigger>
            </TabsList>
            <TabsContent value='overview'>
              <dl className='cx-model-specs'>
                <div>
                  <dt>{t('Provider')}</dt>
                  <dd>{item.brand || t('Custom channel')}</dd>
                </div>
                <div>
                  <dt>{t('Billing type')}</dt>
                  <dd>{t(billingLabels[kind])}</dd>
                </div>
                {model.supported_endpoint_types?.length ? (
                  <div>
                    <dt>{t('Endpoints')}</dt>
                    <dd>{model.supported_endpoint_types.join(' / ')}</dd>
                  </div>
                ) : null}
                {model.parameter_count && (
                  <div>
                    <dt>{t('Parameters')}</dt>
                    <dd>{model.parameter_count}</dd>
                  </div>
                )}
                {model.tags && (
                  <div>
                    <dt>{t('Tags')}</dt>
                    <dd>{model.tags}</dd>
                  </div>
                )}
              </dl>
              <ModelBackendQuickStats model={model} />
              <ModelBackendSignalsSection model={model} />
            </TabsContent>
            <TabsContent value='api'>
              <ModelDetailsApi
                model={scoped}
                resolution={resolution}
                endpointMap={
                  data.endpointMap as Record<
                    string,
                    { path?: string; method?: string }
                  >
                }
              />
            </TabsContent>
            <TabsContent value='performance'>
              <ModelDetailsPerformance model={model} />
            </TabsContent>
          </Tabs>
        </section>
      </div>
    </PricingFrame>
  )
}

const billingLabels = {
  token: 'Token-based',
  request: 'Per request',
  variable: 'Usage rules',
} as const

function ModelPrices({
  model,
  options,
}: {
  model: PricingModel
  options: DisplayOptions
}) {
  const { t } = useTranslation()
  const extras: [PriceType, string][] = [
    ['cache', t('Cached input')],
    ['create_cache', t('Cache write')],
    ['image', t('Image input')],
    ['audio_input', t('Audio input')],
    ['audio_output', t('Audio output')],
  ]
  const rates = getRates(model, options)
  if (!rates) return null
  if (rates.perRequest !== undefined) {
    return (
      <dl className='cx-model-rates'>
        <div>
          <dt>
            <ReceiptText size={18} />
            {t('Per request')}
          </dt>
          <dd>
            <RateCell model={model} options={options} side='request' />
          </dd>
        </div>
      </dl>
    )
  }
  return (
    <>
      <dl className='cx-model-rates'>
        <div>
          <dt>
            <ArrowDownLeft size={18} />
            {t('Input price')}
          </dt>
          <dd>
            <RateCell model={model} options={options} side='input' />
          </dd>
        </div>
        <div>
          <dt>
            <ArrowUpRight size={18} />
            {t('Output price')}
          </dt>
          <dd>
            <RateCell model={model} options={options} side='output' />
          </dd>
        </div>
      </dl>
      <dl className='cx-model-extras'>
        {extras
          .filter(([side]) => Number.isFinite(rates.tokenPrice(side)))
          .map(([side, label]) => (
            <div key={side}>
              <dt>{label}</dt>
              <dd>
                <RateCell model={model} options={options} side={side} />
              </dd>
            </div>
          ))}
      </dl>
    </>
  )
}
