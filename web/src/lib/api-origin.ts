// Only publish addresses that can be used over TLS. Reverse-proxy prefixes
// are allowed. Keep credentials, query strings and shell metacharacters out
// of developer examples and copied URLs.
export function publicAPIOrigin(
  configured: unknown,
  current = window.location.origin
) {
  for (const source of [configured, current]) {
    if (typeof source !== 'string') continue
    const value = source.trim()
    if (!/^https:\/\/[^\s\\?#@"'$\x60]+$/i.test(value)) continue
    try {
      const url = new URL(value)
      if (
        !url.hostname ||
        url.username ||
        url.password ||
        !/^\/[a-zA-Z0-9./_~-]*$/.test(url.pathname)
      ) {
        continue
      }
      return url.origin + url.pathname.replace(/\/+$/, '')
    } catch {
      /* Keep looking for a valid deployment. */
    }
  }
  return ''
}
export const apiProtocols = [
  { value: 'openai', label: 'OpenAI', path: '/v1', guide: '/guide/quickstart' },
  {
    value: 'anthropic',
    label: 'Anthropic',
    path: '/v1/messages',
    guide: '/guide/messages',
  },
  { value: 'gemini', label: 'Gemini', path: '/v1beta', guide: '/guide/gemini' },
]
