import { afterEach, expect, it, vi } from 'vitest'

import { getPaymentMethodName } from '../billing'
import { submitPaymentForm } from '../payment'

afterEach(() => {
  vi.restoreAllMocks()
})
it('submits a signed desktop Alipay form in the current tab, with no local residue', () => {
  const submit = vi
    .spyOn(HTMLFormElement.prototype, 'submit')
    .mockImplementation(function (this: HTMLFormElement) {
      expect(this.action).toBe('https://openapi.alipay.com/gateway.do')
      expect(this.target).toBe('_self')
      expect(this.method).toBe('post')
      expect(new FormData(this).get('biz_content')).toBe(
        '{"subject":"超信云账户充值"}'
      )
    })
  const inputs = {
    method: 'alipay.trade.page.pay',
    sign_type: 'RSA2',
    sign: 'test',
    biz_content: '{"subject":"超信云账户充值"}',
  }
  submitPaymentForm(
    'https://openapi.alipay.com/gateway.do',
    inputs,
    'alipay_page'
  )
  expect(submit).toHaveBeenCalledOnce()
  expect(document.querySelector('form')).toBeNull()
  expect(getPaymentMethodName('alipay_page')).toBe('Alipay · Desktop website')
  expect(() =>
    submitPaymentForm('https://example.org/', inputs, 'alipay_page')
  ).toThrow()
  expect(submit).toHaveBeenCalledOnce()
})
