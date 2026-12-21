export function validEndpoint(value: string) {
  if (
    !value.startsWith('https://') ||
    /[\s\\?#]/.test(value) ||
    value.length > 2048
  ) {
    return false
  }
  try {
    const url = new URL(value)
    return !!url.hostname && !url.username && !url.password
  } catch {
    return false
  }
}

// Match service.NewChannelCredentialContext. Never send the replacement key to /verify.
export async function digest(value?: string) {
  if (!value) return ''
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  )
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')
}
