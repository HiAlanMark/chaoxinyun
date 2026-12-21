import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  ArrowUpRight,
  AudioLines,
  Boxes,
  ChevronDown,
  Layers3,
  RefreshCw,
  Grid2x2,
  ImageIcon,
  MessageSquareText,
  Network,
  Search,
  Video,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import {
  billingKind,
  displayAmount,
  getRates,
  viewerRatio,
} from '@/features/pricing/lib/estimate'
import { UsageQuote } from '@/features/pricing/usage-quote'
import { getLobeIcon } from '@/lib/lobe-icon'
import { modelGuideURL, modelPricingURL } from '@/lib/site-pages'

import { filterCatalog, groupByProvider, type CatalogEntry } from './catalog'
import { levels, mediaFormat } from './formats'
import { MediaLevels } from './media-formats'

import './library.css'

import { CatalogPanel, PageHeader } from './page-header'

function Price({ entry, group }: { entry: CatalogEntry; group: string }) {
  const { t } = useTranslation()
  const m = entry.active
  if (!m) {
    return <span>{t('Pricing is available once a channel is connected.')}</span>
  }
  if (viewerRatio(m, group) === null) {
    return <span>{t('No price available for this group.')}</span>
  }
  if (billingKind(m) === 'variable') {
    return (
      <UsageQuote
        model={m}
        options={{ group, unit: 'M', recharge: false, rate: 1, exchange: 1 }}
        fallback={t('Open model details for usage-based pricing.')}
      />
    )
  }
  const rates = getRates(m, {
    group,
    unit: 'M',
    recharge: false,
    rate: 1,
    exchange: 1,
  })
  if (!rates) return <span>{t('No price available for this group.')}</span>
  if (rates.perRequest !== undefined) {
    return (
      <span>
        {t('Per request')} <b>{displayAmount(rates.perRequest)}</b>
      </span>
    )
  }
  const input = displayAmount(rates.input)
  const output = displayAmount(rates.output)
  return (
    <span>
      {t('Input')} <b>{input}</b>　{t('Output')} <b>{output}</b> / 1M tokens
    </span>
  )
}

function EntryCard({
  entry,
  prices,
  group,
  resolution,
}: {
  group: string
  resolution?: string
  entry: CatalogEntry
  prices: boolean
}) {
  const { t } = useTranslation()
  const logo = entry.logo && getLobeIcon(entry.logo, 36)
  const link = modelPricingURL(entry.id || '', resolution)
  let summary = entry.active?.description || ''
  if (!summary && entry.hint) summary = t(entry.hint)
  if (!summary) summary = t('View supported endpoints and pricing.')
  const kinds = {
    image: t('Image generation'),
    chat: t('Language models'),
    audio: t('Speech and audio'),
    embedding: t('Embeddings'),
    video: t('Video generation'),
  }
  return (
    <article className='cx-card'>
      <div className='cx-card-top'>
        <div className='cx-model-icon'>{logo || <Boxes />}</div>
        <div className='cx-card-info'>
          <h3>
            <a href={link} title={entry.name}>
              {entry.name}
            </a>
          </h3>
          <span title={entry.id}>
            {entry.name === entry.id ? kinds[entry.kind] : entry.id}
          </span>
        </div>
        <span className='cx-state live'>
          <i />
          {t('Connected')}
        </span>
      </div>
      <div className='cx-description'>
        {prices ? <Price entry={entry} group={group} /> : <p>{summary}</p>}
        <MediaLevels id={entry.id} showDuration />
      </div>
      <div className='cx-card-bottom'>
        {entry.id && (
          <a
            className='cx-label cx-card-guide'
            href={modelGuideURL(entry.id, { resolution })}
          >
            {t('API reference')}
          </a>
        )}
        {entry.id && (
          <CopyButton
            className='cx-copy-id'
            iconClassName='size-3.5'
            size='sm'
            value={entry.id}
            tooltip={t('Copy model ID')}
          >
            {t('Model ID')}
          </CopyButton>
        )}
        {entry.active && (
          <a className='cx-card-cta' href={link}>
            {t('Model details')} <ArrowUpRight size={15} />
          </a>
        )}
      </div>
    </article>
  )
}

type Props = {
  pricingGroup: string
  entries: CatalogEntry[]
  loading: boolean
  error: boolean
  retry: () => void
  blocked: boolean
  enabled: boolean
}
const customProvider = '_custom'
export function Market({
  pricingGroup,
  entries,
  loading,
  error,
  retry,
  blocked,
  enabled,
}: Props) {
  const { t } = useTranslation()
  const criteria = useSearch({ from: '/market' })
  const navigate = useNavigate({ from: '/market' })
  const tabs = [
    { key: 'all', label: t('All models'), icon: Grid2x2 },
    { key: 'chat', label: t('Language models'), icon: MessageSquareText },
    { key: 'image', label: t('Image generation'), icon: ImageIcon },
    { key: 'video', label: t('Video generation'), icon: Video },
    { key: 'embedding', label: t('Embeddings'), icon: Network },
    { key: 'audio', label: t('Speech and audio'), icon: AudioLines },
  ]
  const category =
    tabs.find((tab) => tab.key === criteria.category)?.key || 'all'
  const [query, setQuery] = useState(criteria.q ?? '')
  const [prices, setPrices] = useState(false)
  const [limit, setLimit] = useState(24)
  const [expanded, setExpanded] = useState(false)
  const providers = useMemo(() => groupByProvider(entries), [entries])
  const { vendor } = criteria
  const supported = useMemo(() => {
    const subset = filterCatalog(
      entries,
      category,
      '',
      vendor === customProvider ? '' : vendor
    )
    return levels.filter((level) =>
      subset.some((entry) => mediaFormat(entry.id)?.levels.includes(level))
    )
  }, [category, entries, vendor])
  const resolution =
    criteria.resolution && supported.includes(criteria.resolution)
      ? criteria.resolution
      : undefined
  const filtered = useMemo(
    () =>
      filterCatalog(
        entries,
        category,
        query,
        vendor === customProvider ? '' : vendor
      ).filter(
        (entry) =>
          !resolution || mediaFormat(entry.id)?.levels.includes(resolution)
      ),
    [category, entries, query, vendor, resolution]
  )
  const groups = useMemo(() => groupByProvider(filtered), [filtered])
  const visible = useMemo(
    () =>
      groupByProvider(groups.flatMap((group) => group.entries).slice(0, limit)),
    [groups, limit]
  )
  const choices = expanded
    ? providers
    : providers.filter(
        (group, i) => i < 7 || (group.brand || customProvider) === vendor
      )
  function update(
    nextCategory?: string,
    nextVendor?: string,
    text = query,
    level: typeof resolution | null = resolution
  ) {
    setLimit(24)
    const nextLevels =
      level &&
      filterCatalog(
        entries,
        nextCategory || 'all',
        '',
        nextVendor === customProvider ? '' : nextVendor
      ).some((entry) => mediaFormat(entry.id)?.levels.includes(level))
    void navigate({
      search: {
        category: nextCategory === 'all' ? undefined : nextCategory,
        vendor: nextVendor,
        resolution: nextLevels && level ? level : undefined,
        q: text.trim() || undefined,
      },
      replace: true,
      resetScroll: false,
    })
  }
  function reset() {
    setQuery('')
    update(undefined, undefined, '', null)
  }
  const hasFilters =
    query.length > 0 ||
    category !== 'all' ||
    vendor !== undefined ||
    resolution !== undefined
  function renderModels() {
    if (blocked || !enabled) {
      return (
        <div className='cx-library-empty'>
          <Layers3 />
          {blocked ? (
            <a href='/sign-in?redirect=%2Fmarket'>
              {t('Sign in to see connected models and prices.')}
            </a>
          ) : (
            <>
              <strong>{t('No public models')}</strong>
              <a href='/guide/list-models'>{t('Check model access')}</a>
            </>
          )}
        </div>
      )
    }
    if (error) {
      return (
        <div role='alert' className='cx-library-empty'>
          <strong>{t('Could not load active models.')}</strong>
          <button type='button' onClick={retry}>
            {t('Retry')}
          </button>
        </div>
      )
    }
    if (loading) {
      return (
        <div className='cx-library-empty' role='status'>
          {t('Loading...')}
        </div>
      )
    }
    if (!visible.length) {
      return (
        <div className='cx-library-empty' role='status'>
          <Layers3 />
          <strong>
            {entries.length
              ? t('No matching models.')
              : t('No connected models yet')}
          </strong>
          {hasFilters ? (
            <button type='button' onClick={reset}>
              {t('Reset filters')}
            </button>
          ) : (
            <a href='/guide/models'>{t('Check model access')}</a>
          )}
        </div>
      )
    }
    return visible.map(({ brand, entries: models }) => (
      <section className='cx-library-group' key={brand}>
        <h2>
          {(models[0].logo && getLobeIcon(models[0].logo, 25)) || (
            <Boxes size={22} />
          )}
          {brand || t('Custom channel')}
          <span>{groups.find((g) => g.brand === brand)?.entries.length}</span>
        </h2>
        <div className='cx-cards'>
          {models.map((entry) => (
            <EntryCard
              group={pricingGroup}
              resolution={resolution}
              key={entry.id}
              entry={entry}
              prices={prices}
            />
          ))}
        </div>
      </section>
    ))
  }

  return (
    <section id='models' className='cx-library'>
      <PageHeader
        title={t('Model library')}
        summary={t(
          'Filter connected models by provider or capability and compare their prices.'
        )}
        primary={{ href: '#catalog', label: t('Browse models') }}
        secondary={{ href: '/guide/models', label: t('Model documentation') }}
        art={
          <div className='cx-library-art'>
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        }
      />
      <div id='catalog' className='cx-container cx-library-table'>
        {enabled && !blocked && (
          <CatalogPanel
            className='cx-facets'
            title={t('Model filters')}
            count={loading || error ? undefined : filtered.length}
            controls={
              <div className='cx-library-tools'>
                <div className='cx-search'>
                  <Search size={17} />
                  <input
                    type='text'
                    aria-label={t('Search models or providers')}
                    maxLength={256}
                    placeholder={t('Search by model ID or provider')}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setLimit(24)
                    }}
                    onBlur={() => {
                      if ((criteria.q || '') !== query.trim()) {
                        update(category, vendor)
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') update(category, vendor)
                    }}
                  />
                  {query && (
                    <button
                      type='button'
                      aria-label={t('Clear search')}
                      onClick={() => {
                        setQuery('')
                        update(category, vendor, '')
                      }}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
                <span aria-live='polite'>
                  {!loading &&
                    !error &&
                    t('{{size}} providers', { size: groups.length })}
                </span>
                {hasFilters && (
                  <button type='button' onClick={reset}>
                    <RefreshCw size={14} />
                    {t('Clear filters')}
                  </button>
                )}
                <div
                  className='cx-switch'
                  role='group'
                  aria-label={t('Display mode')}
                >
                  <button
                    type='button'
                    aria-pressed={!prices}
                    onClick={() => setPrices(false)}
                  >
                    {t('Overview')}
                  </button>
                  <button
                    type='button'
                    aria-pressed={prices}
                    onClick={() => setPrices(true)}
                  >
                    {t('Pricing')}
                  </button>
                </div>
              </div>
            }
          >
            <div className='cx-library-row'>
              <span>{t('Browse providers')}</span>
              <div
                className='cx-filters'
                role='group'
                aria-label={t('Provider filter')}
              >
                <button
                  type='button'
                  onClick={() => update(category)}
                  aria-pressed={vendor === undefined}
                >
                  {t('All providers')}
                </button>
                {choices.map(({ brand, entries: models }) => (
                  <button
                    type='button'
                    key={brand}
                    aria-pressed={(brand || customProvider) === vendor}
                    onClick={() => update(category, brand || customProvider)}
                  >
                    {(models[0].logo && getLobeIcon(models[0].logo, 17)) || (
                      <Boxes size={16} />
                    )}
                    {brand || t('Custom channel')}
                    <small>{models.length}</small>
                  </button>
                ))}
                {providers.length > 7 && (
                  <button
                    type='button'
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? t('Collapse') : t('Show more')}
                    <ChevronDown size={14} />
                  </button>
                )}
              </div>
            </div>
            <div className='cx-library-row'>
              <span>{t('Filter by capability')}</span>
              <div
                className='cx-filters'
                role='group'
                aria-label={t('Model category')}
              >
                {tabs.map((tab) => (
                  <button
                    type='button'
                    key={tab.key}
                    aria-pressed={category === tab.key}
                    onClick={() => update(tab.key, vendor)}
                  >
                    <tab.icon size={16} />
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            {supported.length > 0 && (
              <div className='cx-library-row'>
                <span>{t('Output resolution')}</span>
                <div
                  className='cx-filters'
                  role='group'
                  aria-label={t('Filter by resolution')}
                >
                  <button
                    type='button'
                    aria-pressed={!resolution}
                    onClick={() => update(category, vendor, query, null)}
                  >
                    {t('All resolutions')}
                  </button>
                  {supported.map((level) => (
                    <button
                      type='button'
                      key={level}
                      aria-pressed={level === resolution}
                      onClick={() => update(category, vendor, query, level)}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CatalogPanel>
        )}
        {renderModels()}
        {!error && !blocked && limit < filtered.length && (
          <button
            className='cx-more'
            type='button'
            onClick={() => setLimit((v) => v + 24)}
          >
            {t('Load more')}
          </button>
        )}
      </div>
    </section>
  )
}
