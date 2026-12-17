import rates from '../../../../router/cxy_infrastructure.json'

export { rates }
export type DeliveryType = 'static' | 'full'

// Traffic packages use a single price based on the entire purchased volume.
// Keep this informational calculator separate from the account ledger.
export function estimateDelivery(
  type: DeliveryType,
  gb: number,
  staticRequests = 0,
  dynamicRequests = 0
) {
  if (
    ![gb, staticRequests, dynamicRequests].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1e12
    ) ||
    gb < 1
  ) {
    return null
  }
  const tier = [...rates.traffic[type]].reverse().find((row) => gb >= row.min)
  if (!tier) return null
  const requestCost =
    type === 'full'
      ? staticRequests * rates.requests.static +
        dynamicRequests * rates.requests.dynamic
      : 0
  const transfer = gb * tier.price
  return {
    rate: tier.price,
    gb,
    requestCost,
    transfer,
    total: Math.round((transfer + requestCost) * 100) / 100,
  }
}
export function capacity(gb: number) {
  if (gb >= 1024 * 1024) return `${gb / (1024 * 1024)} PB`
  if (gb >= 1024) return `${gb / 1024} TB`
  return `${gb} GB`
}

export type ServerKind = 'rental' | 'colocation' | 'defense'
export type AnnualOffer =
  | (typeof rates.rental)[number]
  | (typeof rates.colocation)[number]
export type ServerOffer = AnnualOffer | (typeof rates.defense)[number]
export const rackSizes = ['1U', '2U', '4U', '4U+']
export const cityOptions = (kind: ServerKind) => [
  ...new Set(rates[kind].map((row) => row.city)),
]
export const bandwidthOptions = (offer: AnnualOffer) =>
  [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].filter(
    (size) => size >= offer.bandwidth
  )
export const ipOptions = (offer: AnnualOffer) => [
  offer.ips,
  offer.ips + 1,
  offer.ips + 2,
]

// An unpriced option requires a quote. Never treat it as a free product.
export function estimateServer(
  offer: ServerOffer,
  index: number,
  quantity: number,
  bandwidth?: number,
  ips?: number
) {
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 99 ||
    !Number.isInteger(index) ||
    index < 0
  ) {
    return null
  }
  const monthly = 'plans' in offer
  const base = monthly ? offer.plans[index]?.price : offer.prices[index]
  if (base == null) return null
  let network = 0
  let addresses = 0
  if (!monthly) {
    const speed = bandwidth ?? offer.bandwidth
    const count = ips ?? offer.ips
    if (
      !bandwidthOptions(offer).includes(speed) ||
      !ipOptions(offer).includes(count)
    ) {
      return null
    }
    network = (speed - offer.bandwidth) * offer.perMbps
    addresses = (count - offer.ips) * offer.perIP
  } else if (bandwidth !== undefined || ips !== undefined) {
    return null
  }
  const unit = base + network + addresses
  return {
    base,
    network,
    addresses,
    unit,
    quantity,
    monthly,
    total: unit * quantity,
  }
}
