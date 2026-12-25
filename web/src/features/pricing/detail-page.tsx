import { useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowLeft,
  ChevronDown,
  Terminal,
  MessageSquareText,
  BookOpen,
  KeyRound,
  ArrowDownLeft,
  ArrowUpRight,
  ReceiptText,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { catalog } from '@/features/chaoxinyun/catalog'
import { mediaFormat } from '@/features/chaoxinyun/formats'
import { MediaSpecs } from '@/features/chaoxinyun/media-formats'
import { modelGuideURL } from '@/lib/site-pages'

import {
  GroupPricingSection,
  PricingApiTab,
  ModelBackendQuickStats,
  ModelBackendSignalsSection,
} from './components/model-details'
import { channelModel, usePricingData } from './hooks/use-pricing-data'
import { hasDynamicTokenPrices } from './lib/dynamic-price'
import {
  getRates,
  viewerRatio,
  billingKind,
  type DisplayOptions,
} from './lib/estimate'
import { ChannelQuotes, PassageCapabilitySummary } from './price-summary'
import {
  CalculatorPanel,
  ModelLabel,
  SelectField,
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
  const original = data.models.find((m) => m.model_name === modelId)
  const [channel, setChannel] = useState<{ model: string; id: number }>()
  const offer = original?.channels?.find(
    (x) => channel?.model === modelId && x.channel_id === channel.id
  )
  const required = original?.channels?.some((o) => o.configured)
  const multiple = (original?.channels?.length ?? 0) > 1
  const compare = required && !offer && multiple
  const prompt = required
    ? t('Select a channel before sending a request.')
    : t('Automatic routing uses the existing group price.')
  const model =
    original && offer
      ? channelModel(original, offer, data.pricingGroup)
      : original
  const item = model ? catalog([model])[0] : null
  const [unit, setUnit] = useState<'K' | 'M'>(search.tokenUnit ?? 'M')
  const [recharge, changeRecharge] = useState(search.rechargePrice ?? false)
  const [showExample, setShowExample] = useState(false)
  const [selection, selectFormat] = useState<{ id: string; level: string }>()
  const resolution =
    selection?.id === modelId
      ? selection.level
      : mediaFormat(modelId)?.levels.find(
          (level) => level === search.resolution
        )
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
  params.delete('resolution')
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
  const spec = mediaFormat(modelId)
  let selectedResolution = resolution ?? spec?.defaultResolution
  if (offer?.capability?.resolutions?.length) {
    const allowedUpper = new Set(
      offer.capability.resolutions.map((item) => item.trim().toUpperCase())
    )
    if (
      !selectedResolution ||
      !allowedUpper.has(selectedResolution.trim().toUpperCase())
    ) {
      const matched = spec?.levels.find((lvl) =>
        allowedUpper.has(lvl.trim().toUpperCase())
      )
      selectedResolution = matched ?? offer.capability.resolutions[0]
    }
  }
  const category = {
    chat: t('Language models'),
    image: t('Image generation'),
    video: t('Video generation'),
    audio: t('Speech and audio'),
    embedding: t('Embeddings'),
  }[item.kind]
  const endpoints = (model.supported_endpoint_types ?? []).flatMap((key) => {
    const ep = Object.hasOwn(data.endpointMap, key)
      ? data.endpointMap[key]
      : undefined
    const validPrefix =
      ep?.path?.startsWith('/v1/') ||
      ep?.path?.startsWith('/v2/') ||
      ep?.path?.startsWith('/api/v1/') ||
      ep?.path?.startsWith('/api/v3/')
    if (ep?.path && validPrefix && (!ep.method || ep.method.toUpperCase() === 'POST')) {
      return [ep.path]
    }
    return []
  })
  const canChat = endpoints.includes('/v1/chat/completions')
  const subtitle = [
    item.brand || t('Custom channel'),
    category,
    t(billingLabels[kind]),
  ].join('  ·  ')
  const guide = modelGuideURL(modelId, { resolution })
  const ratio = viewerRatio(model, group)
  const rates = getRates(model, options)
  const variable = kind === 'variable' && ratio !== null
  const showTokenUnits =
    kind === 'token' || (variable && hasDynamicTokenPrices(model))
  const createKeyHref = offer
    ? `/keys?create=1&channel_id=${offer.channel_id}`
    : '/keys'
  const channelControl = original?.channels?.length ? (
    <div className='cx-channel-control'>
      <div className='grid gap-1.5'>
        {(required || multiple) && (
          <h2>{multiple ? t('Compare channels') : t('Upstream channel')}</h2>
        )}
        <p className='text-muted-foreground text-sm'>
          {offer
            ? t(
                'Bind an API key to this passage to call standard model IDs directly without custom headers.'
              )
            : prompt}
        </p>
        {offer && (
          <>
            <PassageCapabilitySummary capability={offer.capability} />
            <div className='flex flex-wrap items-center gap-2 pt-0.5'>
              <a href={createKeyHref} className='cx-passage-bind-btn'>
                <KeyRound size={14} />
                {t('Bind passage & create API key')}
              </a>
              <div className='flex items-center gap-1.5 text-xs'>
                <code>X-CXY-Channel-ID: {offer.channel_id}</code>
                <CopyButton value={`X-CXY-Channel-ID: ${offer.channel_id}`} />
              </div>
            </div>
          </>
        )}
      </div>
      <SelectField
        label={t('Upstream channel')}
        value={String(offer?.channel_id ?? 'auto')}
        options={{
          auto: required ? t('Choose a channel') : t('Automatic routing'),
          ...Object.fromEntries(
            original.channels.map((o) => [
              String(o.channel_id),
              `${o.label || t('Channel')} #${o.channel_id}`,
            ])
          ),
        }}
        onChange={(v) =>
          setChannel(
            v === 'auto' ? undefined : { model: modelId, id: Number(v) }
          )
        }
      />
    </div>
  ) : null
  const scoped = { ...model, enable_groups: ratio === null ? [] : [group] }
  return (
    <PricingFrame>
      <header className='cx-page-header cx-cost-detail'>
        <div className='cx-container'>
          {back}
          <div className='cx-model-intro'>
            <ModelLabel model={model} subtitle={subtitle} />
            <div className='cx-page-actions'>
              {canChat && (
                <a href={`/playground?model=${encodeURIComponent(modelId)}`}>
                  <MessageSquareText size={17} />
                  {t('Playground')}
                </a>
              )}
              <a href={createKeyHref}>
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
        {original && (required || multiple) && (
          <section
            id='channel-prices'
            className='cx-price-table cx-channel-panel'
          >
            {channelControl}
            {multiple && (
              <ChannelQuotes
                model={original}
                options={options}
                selected={offer?.channel_id}
                onSelect={(id) => setChannel({ model: modelId, id })}
              />
            )}
          </section>
        )}
        <div className='cx-detail-layout' data-media={!!spec}>
          <MediaSpecs
            id={modelId}
            resolution={selectedResolution}
            capability={offer?.capability}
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
                  selectedResolution={selectedResolution}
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
                <p role='status'>
                  {compare
                    ? t('Select a channel to see your price.')
                    : t('No price available for this group.')}
                </p>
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
        </div>
        {(model.parameter_count ||
          (model.tags && !spec && model.tags !== category)) && (
          <dl className='cx-model-extras'>
            {model.parameter_count && (
              <div>
                <dt>{t('Parameters')}</dt>
                <dd>{model.parameter_count}</dd>
              </div>
            )}
            {model.tags && model.tags !== category && (
              <div>
                <dt>{t('Tags')}</dt>
                <dd>{model.tags}</dd>
              </div>
            )}
          </dl>
        )}
        {channelControl && !required && !multiple && (
          <details
            className='cx-price-table cx-channel-optional'
            id='channel-prices'
          >
            <summary>
              {t('Upstream channel')} ·{' '}
              {offer
                ? `${offer.label || t('Channel')} #${offer.channel_id}`
                : t('Automatic routing')}
            </summary>
            {channelControl}
          </details>
        )}
        <ModelBackendQuickStats model={model} />
        <ModelBackendSignalsSection model={model} />
        {!!endpoints.length && (!required || !!offer) && (
          <details
            className='cx-price-table cx-cost-breakdown'
            key={modelId}
            onToggle={(event) => setShowExample(event.currentTarget.open)}
          >
            <summary>
              <span>
                <Terminal size={19} />
                {t('Code examples')}
              </span>
              <code>
                <b>POST</b> {endpoints[0]}
              </code>
              <ChevronDown size={17} aria-hidden='true' />
            </summary>
            {showExample && (
              <PricingApiTab
                channelID={offer?.channel_id}
                model={scoped}
                resolution={selectedResolution}
                endpointMap={data.endpointMap}
              />
            )}
          </details>
        )}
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
