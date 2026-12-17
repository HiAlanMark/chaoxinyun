import type { AuthMode } from './phone-api'

// Cap preloads its generic WASM as soon as the widget module runs. Configure
// both assets first, and load the widget only on an explicit user action.
function configureCap() {
  window.CAP_CUSTOM_WASM_URL = new URL(
    '@cap.js/wasm/browser/cap_wasm_bg.wasm',
    import.meta.url
  ).href
  window.CAP_CUSTOM_HASHWX_URL = new URL(
    '@cap.js/wasm/browser/hashwx.wasm',
    import.meta.url
  ).href
  window.CAP_SILENT = true
  window.CAP_CUSTOM_FETCH = (input, init) =>
    fetch(input, {
      ...init,
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'origin',
      headers: { 'Content-Type': 'application/json' },
      body: init?.body ?? '{}',
    })
}

export async function solvePhoneCap(
  mode: AuthMode,
  signal: AbortSignal,
  onProgress: (progress: number) => void
): Promise<string> {
  configureCap()
  await import('cap-widget')
  signal.throwIfAborted()
  const cap = new window.Cap({
    apiEndpoint: `/api/user/phone/cap/${mode}/`,
    'data-cap-worker-count': String(
      Math.min(navigator.hardwareConcurrency || 2, 4)
    ),
  })
  const dispose = () => cap.widget.remove()
  signal.addEventListener('abort', dispose, { once: true })
  cap.addEventListener('progress', (event) => {
    if (!signal.aborted) onProgress(Math.round(event.detail.progress))
  })
  try {
    const result = await cap.solve()
    signal.throwIfAborted()
    if (!result?.success || !result.token) {
      throw new Error('Cap verification failed')
    }
    return result.token
  } finally {
    signal.removeEventListener('abort', dispose)
    dispose()
  }
}
