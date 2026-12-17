import { expect, it } from 'vitest'

import { estimate, getRates, type DisplayOptions } from '../lib/estimate'
import type { PricingModel } from '../types'

const model: PricingModel = {
  id: 1,
  model_name: 'example',
  quota_type: 0,
  model_ratio: 0.5,
  completion_ratio: 3,
  enable_groups: ['default', 'reduced'],
  group_ratio: { default: 1, reduced: 0.5 },
}
const options: DisplayOptions = {
  group: 'default',
  unit: 'M',
  recharge: false,
  rate: 4,
  exchange: 8,
}
const counts = { input: 1_000_000, output: 500_000, requests: 7 }
it('uses actual tokens independent of the display unit and applies one group multiplier', () => {
  expect(estimate(model, options, counts)).toBe(2.5)
  expect(estimate(model, { ...options, unit: 'K' }, counts)).toBe(2.5)
  expect(estimate(model, { ...options, group: 'all' }, counts)).toBe(1.25)
  expect(
    estimate(model, { ...options, group: 'reduced', recharge: true }, counts)
  ).toBe(0.625)
})
it('distinguishes missing or variable rates from zero', () => {
  expect(estimate({ ...model, quota_type: 1 }, options, counts)).toBeNull()
  expect(estimate({ ...model, model_ratio: 0 }, options, counts)).toBe(0)
  expect(
    estimate({ ...model, quota_type: 1, model_price: 2 }, options, counts)
  ).toBe(14)
  expect(getRates({ ...model, billing_expr: 'tier(x)' }, options)).toBeNull()
  expect(getRates({ ...model, quota_type: 2 }, options)).toBeNull()
  expect(estimate(model, options, { ...counts, input: -1 })).toBeNull()
  expect(estimate(model, options, { ...counts, input: 1.5 })).toBeNull()
})
