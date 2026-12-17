import { describe, it, expect } from 'vitest'

import { publicAPIOrigin, apiProtocols } from '../api-origin'

describe('Public API addresses', () => {
  it('uses configured HTTPS, then the current HTTPS deployment and never fabricates a local host', () => {
    expect(
      publicAPIOrigin('https://api.example.net/proxy///', 'https://example.net')
    ).toBe('https://api.example.net/proxy')
    expect(
      publicAPIOrigin('http://localhost:3000', 'https://live.example.net:8443')
    ).toBe('https://live.example.net:8443')
    expect(publicAPIOrigin('', 'http://localhost:39700')).toBe('')
  })
  it.each([
    'http://bad.example',
    'https://user:pass@a.test',
    '//a.test',
    'https://a.test?x=1',
    'https://a.test/#fragment',
    'javascript:bad',
    'https://a.test/""',
    'https://a.test/$(id)',
  ])('does not include unsafe addresses in runnable snippets %s', (value) => {
    expect(publicAPIOrigin(value, 'http://localhost:3000')).toBe('')
  })
  it('exposes the protocol-specific paths served by this gateway', () => {
    expect(apiProtocols.map((p) => p.path)).toEqual([
      '/v1',
      '/v1/messages',
      '/v1beta',
    ])
  })
})
