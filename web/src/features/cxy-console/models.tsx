import { Link } from '@tanstack/react-router'
import { Boxes, LayoutGrid, List, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { CopyButton } from '@/components/copy-button'
import {
  getEndpointTypeLabels,
  getQuotaTypeLabels,
} from '@/features/pricing/constants'
import { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import type { DisplayOptions } from '@/features/pricing/lib/estimate'
import { getModelQuotaType } from '@/features/pricing/lib/filters'
import { PriceSummary } from '@/features/pricing/price-summary'
import type { PricingModel } from '@/features/pricing/types'
import { getLobeIcon } from '@/lib/lobe-icon'
import { modelPricingURL } from '@/lib/site-pages'

import { EmptyBox } from './art'
import { useConsoleNav } from './navigation'
import { useAvailableModels } from './use-available-models'

import './models.css'

export function ConsoleModels(props: { initial: string }) {
  const { t } = useTranslation()
  const endpointLabels: Record<string, string> = getEndpointTypeLabels(t)
  const endpointName = (type: string) =>
    Object.hasOwn(endpointLabels, type) ? endpointLabels[type] : type
  const nav = useConsoleNav()
  const models = useAvailableModels()
  const pricing = usePricingData()
  const [q, setQ] = useState(props.initial)
  const [list, setList] = useState(false)
  const [vendor, setVendor] = useState('')
  const [mode, setMode] = useState('')
  const [limit, setLimit] = useState(30)
  const priceOptions: DisplayOptions = {
    group: pricing.pricingGroup,
    unit: 'M',
    recharge: false,
    rate: pricing.priceRate,
    exchange: pricing.usdExchangeRate,
  }
  const entries = useMemo(() => {
    const data = new Map(pricing.models.map((row) => [row.model_name, row]))
    const vendors = new Map(pricing.vendors.map((row) => [row.id, row]))
    return (
      models.data?.all.map((name) => {
        const meta = data.get(name)
        const company = meta?.vendor_id
          ? vendors.get(meta.vendor_id)
          : undefined
        const multipleConfigured = Boolean(
          meta?.channels &&
          meta.channels.length > 1 &&
          meta.channels.some((offer) => offer.configured)
        )
        return {
          name,
          meta,
          provider: meta?.vendor_name || company?.name,
          icon: meta?.icon || meta?.vendor_icon || company?.icon,
          description: meta?.description,
          endpoints: meta?.supported_endpoint_types ?? [],
          priced: !!meta,
          multipleConfigured,
        }
      }) ?? []
    )
  }, [pricing.models, pricing.vendors, models.data])
  const term = q.trim().toLowerCase()
  const filtered = entries.filter(
    (item) =>
      (!term ||
        [item.name, item.provider, item.description].some((value) =>
          value?.toLowerCase().includes(term)
        )) &&
      (!vendor || vendor === item.provider) &&
      (!mode || item.endpoints.includes(mode))
  )
  const vendors = [
    ...new Set(entries.map((e) => e.provider).filter(Boolean)),
  ].sort()
  const modes = [...new Set(entries.flatMap((e) => e.endpoints))].sort()
  const costLabels = getQuotaTypeLabels(t)
  const billingLabel = (meta?: PricingModel) => {
    if (!meta) return t('Available in your billing group')
    const quotaType = getModelQuotaType(meta)
    return quotaType ? costLabels[quotaType] : t('Usage rules')
  }
  const narrowed = !!(term || mode || vendor)
  return (
    <div className='cxc-scroll cxc-catalog' id='main'>
      <h1 className='cxc-title'>{t('Model catalog')}</h1>
      <section className='cxc-panel'>
        <label className='cxc-model-search'>
          <Search size={19} />
          <input
            type='search'
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search models or providers')}
            aria-label={t('Search models, providers or descriptions')}
          />
        </label>
        <div className='cxc-filterbar'>
          <strong>
            {t('Available models')}
            <span>{filtered.length}</span>
          </strong>
          {vendors.length > 0 && (
            <CloudSelect
              label={t('Provider')}
              value={vendor}
              onChange={setVendor}
              options={[
                { value: '', label: t('All providers') },
                ...vendors.flatMap((v) => (v ? [{ value: v, label: v }] : [])),
              ]}
            />
          )}
          {modes.length > 0 && (
            <CloudSelect
              label={t('Endpoint type')}
              value={mode}
              onChange={setMode}
              options={[
                { value: '', label: t('All endpoints') },
                ...modes.map((v) => ({ value: v, label: endpointName(v) })),
              ]}
            />
          )}
          {narrowed && (
            <button
              type='button'
              className='cxc-link'
              onClick={() => {
                setQ('')
                setMode('')
                setVendor('')
              }}
            >
              {t('Reset')}
            </button>
          )}
          <div>
            <button
              type='button'
              aria-pressed={!list}
              aria-label={t('Grid view')}
              onClick={() => setList(false)}
            >
              <LayoutGrid size={17} />
            </button>
            <button
              type='button'
              aria-pressed={list}
              aria-label={t('List view')}
              onClick={() => setList(true)}
            >
              <List size={17} />
            </button>
          </div>
        </div>
        {models.isError && (
          <button
            type='button'
            className='cxc-outline'
            onClick={() => void models.refetch()}
          >
            {t('Retry')}
          </button>
        )}
        {models.isPending && <div className='cxc-blank'>{t('Loading...')}</div>}
        {models.isSuccess && !filtered.length && (
          <EmptyBox
            label={
              narrowed
                ? t('No matching models')
                : t('No models available in this group')
            }
          />
        )}
        {models.isSuccess && filtered.length > 0 && (
          <div className='cxc-models-grid' data-list={list}>
            {filtered.slice(0, limit).map((model) => (
              <article key={model.name}>
                <div className='cxc-model-heading'>
                  {(model.icon && getLobeIcon(model.icon, 30)) || (
                    <Boxes size={30} strokeWidth={1.5} />
                  )}
                  <h2>{model.name}</h2>
                  <CopyButton
                    size='sm'
                    value={model.name}
                    aria-label={t('Copy model name')}
                  />
                </div>
                <p>{model.description || billingLabel(model.meta)}</p>
                {model.meta && (
                  <div className='text-muted-foreground text-xs'>
                    {model.multipleConfigured ? (
                      <span>{t('Select a channel to see your price.')}</span>
                    ) : (
                      <PriceSummary
                        model={model.meta}
                        options={priceOptions}
                        href={modelPricingURL(model.name)}
                      />
                    )}
                  </div>
                )}
                <div className='cxc-model-tags'>
                  {model.meta && <span>{billingLabel(model.meta)}</span>}
                  {model.provider && <span>{model.provider}</span>}
                  {model.endpoints.slice(0, 3).map((e) => (
                    <span key={e}>{endpointName(e)}</span>
                  ))}
                </div>
                <div className='cxc-model-links'>
                  {model.priced ? (
                    <Link
                      className='cxc-link'
                      to='/pricing'
                      search={{ search: model.name }}
                    >
                      {t('View pricing')}
                    </Link>
                  ) : (
                    <Link className='cxc-link' to='/guide'>
                      {t('API documentation')}
                    </Link>
                  )}
                  {nav.can('/playground') && (
                    <Link
                      to='/playground'
                      className='cxc-outline'
                      search={{ model: model.name }}
                    >
                      {t('Playground')}
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        {limit < filtered.length && (
          <button
            type='button'
            className='cxc-outline cxc-load'
            onClick={() => setLimit((n) => n + 30)}
          >
            {t('Load more')}
          </button>
        )}
      </section>
    </div>
  )
}
