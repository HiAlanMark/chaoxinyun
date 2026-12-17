import { useParams, useSearch } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, BookOpen, KeyRound } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { catalog } from '@/features/chaoxinyun/catalog'

import { ModelDetailsContent } from './components/model-details'
import { EXCLUDED_GROUPS, FILTER_ALL } from './constants'
import { usePricingData } from './hooks/use-pricing-data'
import type { DisplayOptions } from './lib/estimate'
import {
  CalculatorPanel,
  ModelLabel,
  PricingFrame,
  SelectField,
  UnitSwitch,
} from './pricing-elements'

export function PublicModelDetails() {
  const { t } = useTranslation()
  const { modelId } = useParams({ from: '/pricing/$modelId/' })
  const search = useSearch({ from: '/pricing/$modelId/' })
  const data = usePricingData()
  const model = data.models.find((m) => m.model_name === modelId)
  const item = model ? catalog([model])[0] : null
  const groups = (model?.enable_groups || []).filter(
    (g) => !EXCLUDED_GROUPS.includes(g)
  )
  const [unit, setUnit] = useState<'K' | 'M'>(search.tokenUnit ?? 'M')
  const [recharge, changeRecharge] = useState(search.rechargePrice ?? false)
  const [group, setGroup] = useState(search.group ?? FILTER_ALL)
  const options: DisplayOptions = {
    unit,
    group: groups.includes(group) ? group : FILTER_ALL,
    recharge,
    rate: data.priceRate,
    exchange: data.usdExchangeRate,
  }
  const source = window.location.search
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
  return (
    <PricingFrame>
      <section className='cx-cost-hero cx-cost-detail'>
        <div className='cx-container'>
          <div>
            {back}
            <ModelLabel model={model} />
            <p>
              {model.description ||
                (item.hint ? t(item.hint) : model.vendor_description)}
            </p>
            <div className='cx-price-links'>
              <a href='/keys'>
                <KeyRound size={16} />
                {t('Create an API key')}
              </a>
              <a href='/guide/api'>
                <BookOpen size={16} />
                {t('API reference')}
                <ArrowRight size={15} />
              </a>
            </div>
          </div>
        </div>
      </section>
      <div className='cx-container cx-cost-main'>
        <section
          className='cx-price-table cx-cost-breakdown'
          id='model-pricing'
        >
          <div className='cx-cost-heading'>
            <h2>{t('Model details')}</h2>
            <UnitSwitch
              options={options}
              onUnit={setUnit}
              onRecharge={changeRecharge}
            />
          </div>
          <ModelDetailsContent
            customHeader
            model={model}
            groupRatio={data.groupRatio}
            usableGroup={data.usableGroup}
            autoGroups={data.autoGroups}
            priceRate={data.priceRate}
            usdExchangeRate={data.usdExchangeRate}
            tokenUnit={unit}
            showRechargePrice={recharge}
            endpointMap={
              data.endpointMap as Record<
                string,
                { path?: string; method?: string }
              >
            }
          />
        </section>
        <div className='cx-cost-only'>
          {groups.length > 1 && (
            <SelectField
              label={t('Group')}
              value={options.group}
              options={groups}
              all={t('All groups')}
              onChange={setGroup}
            />
          )}
          <CalculatorPanel
            models={[model]}
            selected={modelId}
            select={() => {}}
            options={options}
            details
          />
        </div>
      </div>
    </PricingFrame>
  )
}
