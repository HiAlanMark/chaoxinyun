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
import { useSearch } from '@tanstack/react-router'
import {
  Calculator,
  ChevronRight,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { MediaLevels } from '@/features/chaoxinyun/media-formats'
import { CatalogPanel } from '@/features/chaoxinyun/page-header'

import { FILTER_ALL, getQuotaTypeLabels, getSortLabels } from './constants'
import { useFilters } from './hooks/use-filters'
import { usePricingData } from './hooks/use-pricing-data'
import {
  billingKind,
  getRates,
  viewerRatio,
  type DisplayOptions,
} from './lib/estimate'
import { getModelQuotaType } from './lib/filters'
import {
  CalculatorPanel,
  PricingGroup,
  ModelLabel,
  PricingBanner,
  PricingFrame,
  RateCell,
  SelectField,
  UnitSwitch,
} from './pricing-elements'
import { UsageQuote } from './usage-quote'

function unique(values: (string | undefined)[]) {
  return [
    ...new Set(values.filter((s): s is string => !!s && s !== FILTER_ALL)),
  ]
}
export function Pricing() {
  const { t } = useTranslation()
  const data = usePricingData()
  const { models, error, isLoading, modelOrder, refetch } = data
  const f = useFilters(models, modelOrder)
  const initial = useSearch({ from: '/pricing/' })
  const [grid, setGrid] = useState(initial.view === 'card')
  const [advanced, setAdvanced] = useState(
    f.endpointTypeFilter !== FILTER_ALL ||
      f.tagFilter !== FILTER_ALL ||
      !!initial.sort
  )
  const [limit, setLimit] = useState(40)
  const [selected, select] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function handleSearch(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    document.addEventListener('keydown', handleSearch)
    return () => document.removeEventListener('keydown', handleSearch)
  }, [])
  const rows = f.filteredModels
  const vendors = unique(models.map((m) => m.vendor_name))
  const endpoints = unique(
    models.flatMap((m) => m.supported_endpoint_types || [])
  )
  const options: DisplayOptions = {
    unit: f.tokenUnit,
    group: data.pricingGroup,
    recharge: f.showRechargePrice,
    rate: data.priceRate,
    exchange: data.usdExchangeRate,
  }
  const costLabels = getQuotaTypeLabels(t)
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries({
    vendor: f.vendorFilter,
    quotaType: f.quotaTypeFilter,
    endpointType: f.endpointTypeFilter,
    tag: f.tagFilter,
    sort: f.sortBy,
    tokenUnit: f.tokenUnit,
    search: f.searchInput,
  })) {
    if (
      value &&
      value !== FILTER_ALL &&
      !(key === 'sort' && value === 'recommended') &&
      !(key === 'tokenUnit' && value === 'M')
    ) {
      query.set(key, value)
    }
  }
  if (f.showRechargePrice) query.set('rechargePrice', 'true')
  if (grid) query.set('view', 'card')
  const suffix = query.size ? `?${query.toString()}` : ''
  const clear = () => {
    f.clearFilters()
    f.clearSearch()
    f.setSortBy('recommended')
    setLimit(40)
  }
  const columns = [
    t('Model'),
    t('Billing type'),
    t('Input price'),
    t('Output price'),
    t('Per request'),
    t('Actions'),
  ]
  const active =
    f.hasActiveFilters || !!f.searchInput || f.sortBy !== 'recommended'
  const estimateFor = (name: string) => {
    select(name)
    document.querySelector('#estimate')?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    })
  }
  return (
    <PricingFrame>
      <PricingBanner />
      <div className='cx-container cx-cost-main'>
        <CatalogPanel
          className='cx-price-table'
          title={t('Price list')}
          count={isLoading || error ? undefined : rows.length}
          controls={
            <UnitSwitch
              options={options}
              onRecharge={f.setShowRechargePrice}
              onUnit={f.setTokenUnit}
            />
          }
        >
          <div className='cx-cost-filters'>
            <div className='cx-cost-search'>
              <Search size={17} />
              <input
                type='search'
                ref={input}
                value={f.searchInput}
                onChange={(e) => f.setSearchInput(e.target.value)}
                aria-label={t('Search models or providers')}
                placeholder={t('Search models or providers')}
              />
              {!f.searchInput ? (
                <kbd>Ctrl K</kbd>
              ) : (
                <button
                  type='button'
                  aria-label={t('Clear search')}
                  onClick={f.clearSearch}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <SelectField
              label={t('Provider')}
              value={f.vendorFilter}
              options={vendors}
              all={t('All providers')}
              onChange={f.setVendorFilter}
            />
            <SelectField
              label={t('Billing type')}
              value={f.quotaTypeFilter}
              options={{ ...costLabels, all: t('All billing types') }}
              onChange={f.setQuotaTypeFilter}
            />
            <button
              className='cx-cost-filter-more'
              type='button'
              aria-expanded={advanced}
              onClick={() => setAdvanced(!advanced)}
            >
              <SlidersHorizontal size={15} />
              {t('Filters')}
              {f.activeFilterCount > 0 ? ` ${f.activeFilterCount}` : ''}
            </button>
            <div
              className='cx-cost-views'
              role='group'
              aria-label={t('View mode')}
            >
              <button
                type='button'
                aria-label={t('Table view')}
                aria-pressed={!grid}
                onClick={() => setGrid(false)}
              >
                <List size={17} />
              </button>
              <button
                type='button'
                aria-label={t('Card view')}
                aria-pressed={grid}
                onClick={() => setGrid(true)}
              >
                <LayoutGrid size={16} />
              </button>
            </div>
          </div>
          {advanced && (
            <div className='cx-cost-extra'>
              <SelectField
                label={t('Endpoint type')}
                value={f.endpointTypeFilter}
                options={endpoints}
                all={t('All endpoints')}
                onChange={f.setEndpointTypeFilter}
              />
              <SelectField
                label={t('Tag')}
                value={f.tagFilter}
                options={f.availableTags}
                all={t('All tags')}
                onChange={f.setTagFilter}
              />
              <SelectField
                label={t('Sort by')}
                value={f.sortBy}
                options={getSortLabels(t)}
                onChange={f.setSortBy}
              />
            </div>
          )}
          <div className='cx-cost-note'>
            <span>
              {!isLoading && !error && <PricingGroup group={options.group} />}{' '}
              {t('Token rates are shown per {{amount}} tokens.', {
                amount: `1${f.tokenUnit}`,
              })}
            </span>
            {active && (
              <button type='button' onClick={clear}>
                <RotateCcw size={14} />
                {t('Reset filters')}
              </button>
            )}
          </div>
          {isLoading && (
            <div role='status' className='cx-pricing-empty'>
              {t('Loading model prices…')}
            </div>
          )}
          {!isLoading && error && (
            <div role='alert' className='cx-pricing-empty'>
              {t('Could not load model prices.')}
              <button type='button' onClick={() => void refetch()}>
                {t('Retry')}
              </button>
            </div>
          )}
          {!isLoading && !error && !rows.length && (
            <div className='cx-pricing-empty'>
              <Search size={27} />
              {active
                ? t('No matching models')
                : t('No models are connected yet.')}
              {active ? (
                <button type='button' onClick={clear}>
                  {t('Reset filters')}
                </button>
              ) : (
                <a href='/guide/channels'>{t('Connection guide')}</a>
              )}
            </div>
          )}
          {!isLoading && !error && rows.length > 0 && (
            <div
              role='table'
              aria-label={t('Model pricing')}
              className={`cx-cost-data${grid ? ' is-grid' : ''}`}
            >
              <div role='row' className='cx-cost-labels'>
                {columns.map((label) => (
                  <span role='columnheader' key={label}>
                    {label}
                  </span>
                ))}
              </div>
              {rows.slice(0, limit).map((m) => {
                const link = `/pricing/${encodeURIComponent(m.model_name)}${suffix}`
                const type = getModelQuotaType(m)
                const compare =
                  (m.channels?.length ?? 0) > 1 &&
                  m.channels?.some((o) => o.configured)
                const variable = billingKind(m) === 'variable'
                const unavailable = compare
                  ? t('Select a channel to see your price.')
                  : t('No price available for this group.')
                const available = viewerRatio(m, options.group) !== null
                const costLabel = type ? costLabels[type] : t('Details')
                return (
                  <div role='row' className='cx-cost-row' key={m.model_name}>
                    <div role='cell'>
                      <ModelLabel model={m} href={link} />
                      <MediaLevels id={m.model_name} />
                      {!!m.channels?.length && (
                        <a
                          href={`${link}#channel-prices`}
                          className='cx-textlink text-xs'
                        >
                          {m.channels.some((o) => o.configured)
                            ? t('Choose a channel')
                            : t('Compare channels')}{' '}
                          · {m.channels.length}
                        </a>
                      )}
                    </div>
                    <div data-label={columns[1]} role='cell'>
                      <span className='cx-cost-badge'>
                        {variable ? t('Usage rules') : costLabel}
                      </span>
                    </div>
                    {variable || !available ? (
                      <div
                        className='cx-cost-variable'
                        role='cell'
                        aria-colspan={3}
                      >
                        <a href={link}>
                          {available ? (
                            <UsageQuote
                              model={m}
                              options={options}
                              fallback={t('View billing rules')}
                            />
                          ) : (
                            unavailable
                          )}{' '}
                          <ChevronRight size={14} />
                        </a>
                      </div>
                    ) : (
                      (['input', 'output', 'request'] as const).map(
                        (side, i) => (
                          <div
                            data-label={columns[i + 2]}
                            role='cell'
                            key={side}
                          >
                            <RateCell model={m} options={options} side={side} />
                          </div>
                        )
                      )
                    )}
                    <div className='cx-cost-row-actions' role='cell'>
                      {getRates(m, options) && (
                        <button
                          type='button'
                          onClick={() => estimateFor(m.model_name)}
                        >
                          <Calculator size={15} />
                          {t('Estimate')}
                        </button>
                      )}
                      <a href={link}>
                        {t('Details')}
                        <ChevronRight size={15} />
                      </a>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {rows.length > limit && (
            <button
              type='button'
              className='cx-cost-more'
              onClick={() => setLimit(limit + 40)}
            >
              {t('Show more')}
            </button>
          )}
        </CatalogPanel>
        {!isLoading && !error && (
          <CalculatorPanel
            models={rows}
            options={options}
            selected={selected}
            select={select}
          />
        )}
        <div className='cx-cost-guide'>
          <h2>{t('Understanding model prices')}</h2>
          <div>
            {[
              [
                t('Token-based'),
                t(
                  'Multiply input and output token counts by their respective rates. Add the two amounts after converting to the displayed unit.'
                ),
                '/guide/billing',
              ],
              [
                t('Per request'),
                t(
                  'Multiply the request rate by the number of calls. Check the model details for the supported specifications.'
                ),
                '/guide/models',
              ],
              [
                t('Usage rules'),
                t(
                  'Some models use tiers, duration, cache or media-specific rates. Check the model rules and reconcile the actual charge in usage logs.'
                ),
                '/usage-logs/common',
              ],
            ].map(([label, desc, href]) => (
              <a href={href} key={label}>
                <h3>
                  {label}
                  <ChevronRight size={16} />
                </h3>
                <p>{desc}</p>
              </a>
            ))}
          </div>
        </div>
      </div>
    </PricingFrame>
  )
}
