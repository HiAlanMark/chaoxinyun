import { useTranslation } from 'react-i18next'

import { channelModel } from './hooks/use-pricing-data'
import {
  billingKind,
  getRates,
  viewerRatio,
  type DisplayOptions,
} from './lib/estimate'
import { RateCell } from './pricing-elements'
import type { ChannelModelCapability, PricingModel } from './types'
import { UsageQuote } from './usage-quote'

export function PassageCapabilitySummary({
  capability,
}: {
  capability?: ChannelModelCapability
}) {
  if (!capability) return null
  const chips: string[] = []
  if (capability.resolutions?.length) {
    chips.push(capability.resolutions.join(' / '))
  }
  if (capability.duration) {
    chips.push(capability.duration)
  }
  if (capability.formats?.length) {
    chips.push(capability.formats.map((f) => f.toUpperCase()).join('/'))
  }
  if (!chips.length && !capability.note) return null
  return (
    <span className='cx-passage-caps'>
      {chips.length > 0 && (
        <small className='cx-passage-cap-chips'>{chips.join(' · ')}</small>
      )}
      {capability.note && (
        <small className='cx-passage-cap-note'>{capability.note}</small>
      )}
    </span>
  )
}

export function PriceSummary({
  model,
  options,
  href,
}: {
  model: PricingModel
  options: DisplayOptions
  href?: string
}) {
  const { t } = useTranslation()
  const unavailable = (
    <span className='cx-rate-help'>
      {t('No price available for this group.')}
    </span>
  )
  if (viewerRatio(model, options.group) === null) return unavailable
  if (billingKind(model) === 'variable') {
    return (
      <UsageQuote
        model={model}
        options={options}
        fallback={
          href ? (
            <a href={href} className='cx-textlink'>
              {t('View billing rules')}
            </a>
          ) : (
            t('View billing rules')
          )
        }
      />
    )
  }
  const rates = getRates(model, options)
  if (!rates) return unavailable
  if (rates.perRequest !== undefined) {
    return (
      <span className='cx-rate-per-call'>
        <RateCell model={model} options={options} side='request' />
      </span>
    )
  }
  return (
    <dl className='cx-rate-pair'>
      {(['input', 'output'] as const).map((side) => (
        <div key={side}>
          <dt>{side === 'input' ? t('Input') : t('Output')}</dt>
          <dd>
            <RateCell model={model} options={options} side={side} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ChannelQuotes({
  model,
  options,
  selected,
  href,
  onSelect,
}: {
  model: PricingModel
  options: DisplayOptions
  selected?: number
  href?: string
  onSelect?: (channelId: number) => void
}) {
  const { t } = useTranslation()
  return (
    <ul className='cx-channel-quotes' aria-label={t('Compare channels')}>
      {model.channels?.map((o) => (
        <li
          key={o.channel_id}
          aria-current={selected === o.channel_id || undefined}
          className={onSelect ? 'cx-channel-selectable' : undefined}
          onClick={onSelect ? () => onSelect(o.channel_id) : undefined}
        >
          <span className='cx-channel-label'>
            <span>
              {o.label || t('Channel')} <small>#{o.channel_id}</small>
            </span>
            <PassageCapabilitySummary capability={o.capability} />
          </span>
          <PriceSummary
            model={channelModel(model, o, options.group)}
            options={options}
            href={href}
          />
        </li>
      ))}
    </ul>
  )
}
