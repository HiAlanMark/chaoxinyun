import { afterEach, expect, it, vi } from 'vitest'

import { getPaymentMethodName } from '../billing'
import { submitPaymentForm } from '../payment'

const gateway = 'https://openapi.alipay.com/gateway.do'
const signed = {
  app_id: '2021000000000001',
  method: 'alipay.trade.page.pay',
  format: 'JSON',
  charset: 'utf-8',
  sign_type: 'RSA2',
  sign: 'test+/sign==',
  timestamp: '2026-01-02 03:04:05',
  version: '1.0',
  notify_url: 'https://pay.example.com/api/user/alipay/notify',
  return_url: 'https://pay.example.com/api/user/alipay/return',
  biz_content:
    '{"subject":"超信云账户充值 + & %","total_amount":"10.00","product_code":"FAST_INSTANT_TRADE_PAY"}',
}

afterEach(() => {
  vi.restoreAllMocks()
})

it('posts only the original UTF-8 business JSON and sends each signed common parameter exactly once in the Alipay gateway query', () => {
  const submit = vi
    .spyOn(HTMLFormElement.prototype, 'submit')
    .mockImplementation(function (this: HTMLFormElement) {
      const action = new URL(this.action)
      expect(action.origin + action.pathname).toBe(gateway)
      expect(action.searchParams.getAll('charset')).toEqual(['utf-8'])
      expect(this.target).toBe('_self')
      expect(this.method).toBe('post')
      expect(this.acceptCharset).toBe('UTF-8')
      expect(this.enctype).toBe('application/x-www-form-urlencoded')
      const { biz_content, ...common } = signed
      expect([...action.searchParams]).toHaveLength(Object.keys(common).length)
      expect(Object.fromEntries(action.searchParams)).toEqual(common)
      const form = new FormData(this)
      expect([...form]).toEqual([['biz_content', biz_content]])
      const body = new URLSearchParams()
      form.forEach((value, key) => body.append(key, String(value)))
      const decoded = new URLSearchParams(body.toString())
      expect({
        ...Object.fromEntries(action.searchParams),
        ...Object.fromEntries(decoded),
      }).toEqual(signed)
    })
  submitPaymentForm(gateway, Object.freeze({ ...signed }), 'alipay_page')
  expect(submit).toHaveBeenCalledOnce()
  expect(document.querySelector('form')).toBeNull()
  expect(getPaymentMethodName('alipay_page')).toBe('Alipay · Desktop website')
})

it.each([
  ['https://openapi.alipay.com/gateway.do?charset=gbk', {}],
  ['https://example.org/', {}],
  [gateway, { charset: 'gbk' }],
  [gateway, { charset: undefined }],
  [gateway, { sign: '' }],
  [gateway, { sign_type: 'RSA' }],
  [gateway, { method: 'alipay.trade.query' }],
  [gateway, { biz_content: {} }],
  [gateway, { biz_content: '' }],
  [gateway, { submit: 'unsupported' }],
] as const)(
  'rejects an invalid direct payment destination or field before submitting (%#)',
  (url, fields) => {
    const submit = vi
      .spyOn(HTMLFormElement.prototype, 'submit')
      .mockImplementation(() => {})
    expect(() =>
      submitPaymentForm(url, { ...signed, ...fields }, 'alipay_page')
    ).toThrow('Invalid Alipay checkout')
    expect(submit).not.toHaveBeenCalled()
    expect(document.querySelector('form')).toBeNull()
  }
)

it('keeps indirect payment fields in their original POST body', () => {
  const params = { type: 'alipay', charset: 'utf-8', money: 10, sign: 'legacy' }
  const action = 'https://pay.example.com/submit'
  const submit = vi
    .spyOn(HTMLFormElement.prototype, 'submit')
    .mockImplementation(function (this: HTMLFormElement) {
      expect(this.action).toBe(action)
      expect(Object.fromEntries(new FormData(this))).toEqual({
        ...params,
        money: '10',
      })
    })
  submitPaymentForm(action, params, 'alipay')
  expect(submit).toHaveBeenCalledOnce()
  expect(document.querySelector('form')).toBeNull()
})
