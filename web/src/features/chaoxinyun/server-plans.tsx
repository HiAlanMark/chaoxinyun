import {
  MapPin,
  Network,
  Server,
  Calculator,
  Check,
  Minus,
  Plus,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { Input } from '@/components/ui/input'

import {
  rates,
  cityOptions,
  rackSizes,
  bandwidthOptions,
  ipOptions,
  estimateServer,
  type ServerKind,
  type ServerOffer,
} from './infrastructure'

import './server-plans.css'

type Money = (value: number) => string
const choices = (values: string[]) =>
  values.map((label) => ({ value: label, label }))

export function ServerPlans({
  kind,
  money,
}: {
  kind: ServerKind
  money: Money
}) {
  const { t } = useTranslation()
  const cities = cityOptions(kind)
  const [region, setRegion] = useState(cities[0])
  const city = cities.includes(region) ? region : cities[0]
  const available: ServerOffer[] = rates[kind].filter(
    (item) => item.city === city
  )
  return (
    <div className='cx-servers'>
      <div
        className='cx-region-pick'
        role='group'
        aria-label={t('Datacenter region')}
      >
        <span>
          <MapPin size={17} />
          {t('Datacenter region')}
        </span>
        {cities.map((value) => (
          <button
            type='button'
            key={value}
            aria-pressed={value === city}
            onClick={() => setRegion(value)}
          >
            {value}
          </button>
        ))}
      </div>
      <LocationPicker
        key={kind + city}
        available={available}
        kind={kind}
        money={money}
      />
    </div>
  )
}

function LocationPicker({
  available,
  kind,
  money,
}: {
  available: ServerOffer[]
  kind: ServerKind
  money: Money
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const offer = available[index]
  const lines = [...new Set(available.map((row) => row.line))]
  const rooms = available
    .filter((row) => row.line === offer.line && 'room' in row)
    .flatMap((row) => ('room' in row ? [row.room] : []))
  return (
    <div className='cx-server-layout'>
      <div className='cx-server-plans'>
        <div className='cx-server-picks'>
          <div>
            <span>
              <Network size={16} />
              {t('Carrier')}
            </span>
            {lines.length > 1 ? (
              <CloudSelect
                label={t('Carrier')}
                options={choices(lines)}
                value={offer.line}
                onChange={(v) =>
                  setIndex(available.findIndex((row) => row.line === v))
                }
              />
            ) : (
              <strong>{offer.line}</strong>
            )}
          </div>
          <div>
            <span>
              <Server size={16} />
              {'room' in offer ? t('Datacenter') : t('Hardware')}
            </span>
            {'room' in offer && rooms.length > 1 ? (
              <CloudSelect
                label={t('Datacenter')}
                options={choices(rooms)}
                value={offer.room}
                onChange={(v) =>
                  setIndex(
                    available.findIndex(
                      (row) =>
                        row.line === offer.line &&
                        'room' in row &&
                        row.room === v
                    )
                  )
                }
              />
            ) : (
              <strong>{'room' in offer ? offer.room : offer.hardware}</strong>
            )}
          </div>
        </div>
      </div>
      <PlanCalculator key={index} offer={offer} kind={kind} money={money} />
    </div>
  )
}

function PlanCalculator({
  offer,
  kind,
  money,
}: {
  offer: ServerOffer
  kind: ServerKind
  money: Money
}) {
  const { t } = useTranslation()
  const monthly = 'plans' in offer
  const rental = kind === 'rental'
  const [selected, setSelected] = useState(0)
  const [bandwidth, setBandwidth] = useState(
    monthly ? undefined : offer.bandwidth
  )
  const [ips, setIps] = useState(monthly ? undefined : offer.ips)
  const [count, setCount] = useState('1')
  const quantity = Number(count)
  const validCount =
    Number.isInteger(quantity) && quantity >= 1 && quantity <= 99
  const unit = monthly ? t('billing month') : t('billing year')
  const negotiated = t('Price on request')
  const yearlyHeaders = rental
    ? ['CPU', t('Memory'), t('Disk')]
    : [t('Rack space'), t('Bandwidth'), t('IP addresses')]
  const headers = monthly ? [t('Protection'), t('Bandwidth')] : yearlyHeaders
  const rows = monthly
    ? offer.plans.map((plan) => ({
        values: [`${plan.protection} Gbps`, `${plan.bandwidth} Mbps`],
        price: plan.price,
      }))
    : offer.prices.map((price, i) => {
        const h = rates.hardware[i]
        const values = rental
          ? [
              h.cpu === '8' ? t('8 cores') : h.cpu,
              `${h.memory} GB`,
              `${h.disk} GB`,
            ]
          : [
              rackSizes[i] === '4U+' ? t('Above 4U') : rackSizes[i],
              `${offer.bandwidth} Mbps`,
              `${offer.ips} IP`,
            ]
        return { values, price }
      })
  const quote = estimateServer(offer, selected, quantity, bandwidth, ips)
  const negotiable = rows[selected].price == null
  function renderEstimate() {
    if (quote) {
      return (
        <>
          <dl>
            <div>
              <dt>{t('Base price per server')}</dt>
              <dd>{money(quote.base)}</dd>
            </div>
            {!monthly && (
              <>
                <div>
                  <dt>{t('Additional bandwidth')}</dt>
                  <dd>+ {money(quote.network)}</dd>
                </div>
                <div>
                  <dt>{t('Additional addresses')}</dt>
                  <dd>+ {money(quote.addresses)}</dd>
                </div>
              </>
            )}
          </dl>
          <div>
            <span>
              {t('Estimated cost')} × {quote.quantity}
            </span>
            <strong>
              {money(quote.total)}
              <small> / {unit}</small>
            </strong>
          </div>
        </>
      )
    }
    if (negotiable) {
      return (
        <>
          <strong>{negotiated}</strong>
          <p>{t('This configuration needs an individual quote.')}</p>
        </>
      )
    }
    return <p role='alert'>{t('Enter a quantity between 1 and 99.')}</p>
  }

  return (
    <>
      <div className='cx-plan-table'>
        <div className='cx-rate-table cx-server-table'>
          <table aria-label={t('Server reference rates')}>
            <thead>
              <tr>
                {headers.map((title) => (
                  <th scope='col' key={title}>
                    {title}
                  </th>
                ))}
                <th scope='col'>
                  {monthly
                    ? t('Monthly reference price')
                    : t('Base annual price')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ values, price }, i) => (
                <tr
                  key={values.join('-')}
                  data-active={i === selected}
                  onClick={() => setSelected(i)}
                >
                  {values.map((value, k) => (
                    <td key={headers[k]} data-field={headers[k]}>
                      {k === 0 ? (
                        <button
                          type='button'
                          aria-pressed={i === selected}
                          onClick={() => setSelected(i)}
                        >
                          <span>
                            {i === selected && (
                              <Check size={13} strokeWidth={3} />
                            )}
                          </span>
                          {value}
                        </button>
                      ) : (
                        value
                      )}
                    </td>
                  ))}
                  <td data-field={t('Reference price')}>
                    <b>{price == null ? negotiated : money(price)}</b>
                    {price != null && <small> / {unit}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {monthly ? (
          <p className='cx-business-note'>
            {t(
              'Protected plans include the listed bandwidth. Protection capacity and network bandwidth are measured separately.'
            )}
          </p>
        ) : (
          <div className='cx-server-base'>
            <span>
              {t('Included per server')}{' '}
              <b>
                {offer.bandwidth} Mbps · {offer.ips} IP
              </b>
            </span>
            <span>
              {t('Additional bandwidth')}{' '}
              <b>
                {money(offer.perMbps)} / Mbps / {unit}
              </b>
            </span>
            <span>
              {t('Additional addresses')}{' '}
              <b>
                {money(offer.perIP)} / IP / {unit}
              </b>
            </span>
          </div>
        )}
      </div>
      <aside className='cx-server-calculator' aria-label={t('Cost calculator')}>
        <h3>
          <Calculator size={19} />
          {t('Cost calculator')}
        </h3>
        <p>
          {offer.city} · {offer.line} · {rows[selected].values[0]}
        </p>
        {!monthly && !negotiable && (
          <div className='cx-server-choices'>
            <div>
              <span>{t('Bandwidth')}</span>
              <CloudSelect
                label={t('Bandwidth')}
                value={String(bandwidth)}
                options={bandwidthOptions(offer).map((n) => ({
                  label: `${n} Mbps`,
                  value: String(n),
                }))}
                onChange={(v) => setBandwidth(Number(v))}
              />
            </div>
            <div>
              <span>{t('IP addresses')}</span>
              <CloudSelect
                label={t('IP addresses')}
                value={String(ips)}
                options={ipOptions(offer).map((n) => ({
                  label: `${n} IP`,
                  value: String(n),
                }))}
                onChange={(v) => setIps(Number(v))}
              />
            </div>
          </div>
        )}
        {!negotiable && (
          <div className='cx-machine-count'>
            <label htmlFor='server-count'>{t('Server count')}</label>
            <div>
              <button
                type='button'
                aria-label={t('Decrease server count')}
                disabled={quantity <= 1}
                onClick={() => setCount(String(Math.max(1, quantity - 1)))}
              >
                <Minus size={15} />
              </button>
              <Input
                aria-invalid={!validCount}
                type='text'
                inputMode='numeric'
                value={count}
                maxLength={2}
                id='server-count'
                onChange={(e) => {
                  if (/^\d{0,2}$/.test(e.target.value)) setCount(e.target.value)
                }}
              />
              <button
                type='button'
                aria-label={t('Increase server count')}
                disabled={quantity >= 99}
                onClick={() => setCount(String(Math.min(99, quantity + 1)))}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        )}
        <div aria-live='polite' className='cx-quote-result'>
          {renderEstimate()}
        </div>
      </aside>
    </>
  )
}
