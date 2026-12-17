import { expect, it } from 'vitest'

import {
  estimateDelivery,
  estimateServer,
  rates,
  cityOptions,
  ipOptions,
  bandwidthOptions,
} from '../infrastructure'

it.each([
  ['static', 1, 0, 0, 0.2],
  ['static', 10240, 0, 0, 1843.2],
  ['static', 50 * 1024, 0, 0, 7680],
  ['static', 1024 * 1024, 0, 0, 104857.6],
  ['full', 100 * 1024, 100, 80, 16401],
  ['full', 10 * 1024, 0, 0, 2048],
  ['full', 100 * 1024 - 1, 0, 0, 18431.82],
] as const)(
  'calculates %s at %s GB using the purchased package tier',
  (kind, gb, s, d, total) => {
    expect(estimateDelivery(kind, gb, s, d)?.total).toBeCloseTo(total)
  }
)
it('omits request costs on static packages and rejects invalid sizes', () => {
  expect(estimateDelivery('static', 100, 50, 24)?.total).toBe(20)
  expect(estimateDelivery('static', 0)).toBeNull()
  expect(estimateDelivery('full', Infinity)).toBeNull()
  expect(estimateDelivery('full', 5, -1)).toBeNull()
})

it('covers each verified datacenter and distinguishes a negotiated quote from zero', () => {
  expect(cityOptions('rental')).toHaveLength(7)
  expect(cityOptions('colocation')).toHaveLength(7)
  expect(cityOptions('defense')).toHaveLength(7)
  expect(new Set(rates.colocation.map((o) => o.room)).size).toBe(13)
  expect(rates.rental).toHaveLength(20)
  expect(rates.colocation).toHaveLength(32)
  expect(rates.defense).toHaveLength(13)
  const locations = new Set<string>()
  const annual = [...rates.rental, ...rates.colocation]
  let priced = 0,
    negotiable = 0
  for (const offer of annual) {
    const id = offer.city + offer.room + offer.line
    expect(locations.has(id)).toBe(false)
    locations.add(id)
    offer.prices.forEach((price, i) => {
      if (price === null) {
        expect(estimateServer(offer, i, 1)).toBeNull()
        negotiable++
        return
      }
      priced++
      expect(estimateServer(offer, i, 1)?.total).toBe(price)
      for (const b of bandwidthOptions(offer)) {
        for (const n of ipOptions(offer)) {
          const result = estimateServer(offer, i, 3, b, n)
          expect(result?.total).toBe(
            3 *
              (price +
                (b - offer.bandwidth) * offer.perMbps +
                (n - offer.ips) * offer.perIP)
          )
        }
      }
    })
  }
  for (const offer of rates.defense) {
    offer.plans.forEach(({ price }, i) => {
      if (price === null) {
        expect(estimateServer(offer, i, 1)).toBeNull()
        negotiable++
        return
      }
      priced++
      expect(estimateServer(offer, i, 2)).toMatchObject({
        total: 2 * price,
        monthly: true,
      })
      expect(estimateServer(offer, i, 2, 100, 1)).toBeNull()
    })
  }
  expect([priced, negotiable]).toEqual([214, 33])
})
it.each([
  ['rental', '浙江杭州', '电信', '杭州电信梅花楼机房', 0, 5, 1, 8000],
  ['rental', '浙江杭州', '电信', '杭州电信梅花楼机房', 0, 20, 1, 11750],
  ['rental', '浙江杭州', '电信', '杭州电信梅花楼机房', 0, 100, 2, 32750],
  ['rental', '浙江台州', 'BGP', '台州BGP机房', 0, 100, 2, 69000],
  ['rental', '江苏常州', '移动', '常州移动机房', 2, 30, 3, 15000],
  ['colocation', '浙江杭州', '联通', '省联通', 0, 5, 1, 6500],
  ['colocation', '浙江杭州', '联通', '电信梅花楼', 0, 5, 1, 6000],
  ['colocation', '浙江嘉兴', '电信+联通+移动', '嘉兴联通', 2, 50, 4, 26000],
  ['colocation', '浙江嘉兴', '电信+联通+移动', '嘉兴电信', 1, 20, 3, 14000],
] as const)(
  'matches the %s quote for %s %s %s',
  (kind, city, line, room, i, b, n, total) => {
    const row = rates[kind].find(
      (o) => o.city === city && o.line === line && o.room === room
    )
    expect(row && estimateServer(row, i, 1, b, n)?.total).toBe(total)
  }
)
it('rejects unlisted speeds, invalid quantities or IP counts', () => {
  const row = rates.rental[0]
  for (const n of [0, -1, 100, 1.5, Number.NaN, Infinity]) {
    expect(estimateServer(row, 0, n)).toBeNull()
  }
  expect(estimateServer(row, 0, 1, 15, 1)).toBeNull()
  expect(estimateServer(row, 0, 1, 5, 4)).toBeNull()
  expect(estimateServer(row, -1, 1)).toBeNull()
})
