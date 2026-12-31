import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { availablePath, pageMeta } from '@/lib/site-pages'

import { catalog } from '../catalog'
import { GuidePage } from '../documents'
import type { Inventory } from '../index'
import { guideModels, modelAPIs, modelExample } from '../model-guides'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useLocation: ({ select }: { select: (url: Location) => string }) =>
    select(window.location),
}))
vi.mock('../index', () => ({
  Portal: ({ reader: Reader }: { reader: ComponentType<Inventory> }) => (
    <Reader {...inventory} />
  ),
}))
vi.mock('@/hooks/use-api-origin', () => ({
  useAPIOrigin: () => 'https://cloud.example',
}))
vi.mock('@/components/copy-button', () => ({
  CopyButton: ({
    value,
    tooltip,
    children,
  }: {
    value: string
    tooltip: string
    children?: string
  }) => (
    <button type='button' data-value={value}>
      {tooltip || children}
    </button>
  ),
}))

const records = [
  { model_name: 'MiniMax-H3', supported_endpoint_types: ['video', 'resp'] },
  { model_name: 'happywan-prime', supported_endpoint_types: ['video', 'resp'] },
  { model_name: 'provider/test-a', supported_endpoint_types: ['chat'] },
  { model_name: 'qwen-image-3.0', supported_endpoint_types: ['image', 'resp'] },
  { model_name: 'unknown', supported_endpoint_types: ['private'] },
]
function makeData() {
  return {
    entries: catalog(
      records.map((record, id) => ({
        ...record,
        id,
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ['default'],
        quota_type: 0,
      }))
    ),
    endpointMap: {
      video: { path: '/v1/videos', method: 'POST' },
      chat: { path: '/v1/chat/completions', method: 'POST' },
      resp: { path: '/v1/responses', method: 'POST' },
      image: { path: '/v1/images/generations', method: 'POST' },
      private: {
        path: 'https://upstream.invalid/v1/chat/completions',
        method: 'POST',
      },
    },
    loading: false,
    blocked: false,
    enabled: true,
    error: false,
    retry: vi.fn(),
  }
}
let inventory = makeData()
afterEach(() => {
  inventory = makeData()
  window.history.replaceState(null, '', '/')
})
function show(path: string) {
  window.history.replaceState(null, '', path)
  render(<GuidePage />)
  return within(screen.getByRole('article'))
}
it('opens the full endpoint reference with the model and the chosen resolution in the main request', () => {
  const page = show(
    '/guide/videos?model=happywan-prime&api=videos&resolution=4K'
  )
  expect(
    page.getByRole('link', { name: '返回 happywan-prime' })
  ).toHaveAttribute('href', '/guide/models/happywan-prime?resolution=4K')
  const firstRequest = page
    .getAllByRole('button', { name: '复制代码' })[0]
    .getAttribute('data-value')
  expect(firstRequest).toContain('"model": "happywan-prime"')
  expect(firstRequest).toContain('"resolution": "4K"')
  expect(firstRequest).not.toContain('MiniMax-H3')
})

it('ignores unlisted models and unrelated operations in article URLs', () => {
  const page = show('/guide/videos?model=provider%2Ftest-a&api=videos')
  expect(page.queryByRole('link', { name: /返回 provider/ })).toBeNull()
  expect(page.getByRole('button', { name: '复制页面链接' })).toHaveAttribute(
    'data-value',
    `${window.location.origin}/guide/videos`
  )
})

it('keeps the requested model in the reference link and accepts an explicitly advertised editing endpoint', () => {
  const image = inventory.entries.find(
    (entry) => entry.id === 'qwen-image-3.0'
  )?.active
  if (!image) throw new Error('Missing image fixture')
  image.supported_endpoint_types = ['image', 'edit', 'resp']
  Object.assign(inventory.endpointMap, {
    edit: { method: 'POST', path: '/v1/images/edits' },
  })
  const page = show(
    '/guide/models/qwen-image-3.0?api=image-edits&resolution=2K'
  )
  expect(page.getByRole('button', { name: '复制代码' })).toHaveAttribute(
    'data-value',
    expect.stringContaining('"image": "https://example.com/source.png"')
  )
  const link = page.getByRole('link', { name: '请求参数' }).getAttribute('href')
  expect(link).toContain('/guide/image-edits?model=qwen-image-3.0')
  expect(link).toContain('resolution=2K#fields')
})

it('opens the matching operation and resolution in both search boxes and links individual operations directly', () => {
  const page = show('/guide/models')
  expect(page.getByText('模型文档')).toBeVisible()
  const needle = 'happywan-prime /v1/responses 4k'
  const href = '/guide/models/happywan-prime?api=responses&resolution=4K'
  fireEvent.change(page.getByRole('searchbox', { name: '搜索模型' }), {
    target: { value: needle },
  })
  expect(page.getByRole('link', { name: 'happywan-prime' })).toHaveAttribute(
    'href',
    href
  )
  expect(page.getByRole('link', { name: '创建响应' })).toHaveAttribute(
    'href',
    href
  )
  expect(page.getByRole('link', { name: '创建视频任务' })).toHaveAttribute(
    'href',
    '/guide/models/happywan-prime?resolution=4K'
  )
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索文档' }), {
    target: { value: needle },
  })
  expect(
    within(screen.getByRole('navigation', { name: '文档目录' })).getByRole(
      'link',
      { name: /happywan-prime/ }
    )
  ).toHaveAttribute('href', href)
})

it('filters the model directory by task and combines it with the resolution query', () => {
  const page = show('/guide/models')
  const image = page.getByRole('button', { name: 'Image generation' })
  fireEvent.click(image)
  expect(image).toHaveAttribute('aria-pressed', 'true')
  expect(page.getByRole('link', { name: 'qwen-image-3.0' })).toBeVisible()
  expect(page.queryByRole('link', { name: 'MiniMax-H3' })).toBeNull()
  fireEvent.change(page.getByRole('searchbox', { name: '搜索模型' }), {
    target: { value: '768P' },
  })
  expect(page.getByText('没有匹配的模型。')).toBeVisible()
  fireEvent.click(page.getByRole('button', { name: 'All models' }))
  expect(page.getByRole('link', { name: 'MiniMax-H3' })).toBeVisible()
})

it('links the directory and search results to the published model, including namespaced identifiers', () => {
  const article = show('/guide/models')
  const search = article.getByRole('searchbox', { name: '搜索模型' })
  fireEvent.change(search, { target: { value: '768P' } })
  expect(article.getByRole('link', { name: 'MiniMax-H3' })).toHaveAttribute(
    'href',
    '/guide/models/MiniMax-H3'
  )
  expect(article.queryByText('happywan-prime')).toBeNull()
  fireEvent.change(search, { target: { value: '/v1/chat/completions' } })
  expect(
    article.getByRole('link', { name: 'provider/test-a' })
  ).toHaveAttribute('href', '/guide/models/provider%2Ftest-a')
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索文档' }), {
    target: { value: 'MiniMax-H3' },
  })
  expect(
    within(screen.getByRole('navigation', { name: '文档目录' })).getByRole(
      'link',
      { name: /MiniMax-H3/ }
    )
  ).toHaveAttribute('href', '/guide/models/MiniMax-H3')
})
it('uses the selected video model in a copyable request, then changes the payload and result links with the endpoint', () => {
  const page = show('/guide/models/MiniMax-H3')
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(
    'MiniMax-H3'
  )
  expect(
    page.getByRole('button', { name: '复制完整接口地址' })
  ).toHaveAttribute('data-value', 'https://cloud.example/v1/videos')
  const code = () =>
    page.getByRole('button', { name: '复制代码' }).getAttribute('data-value')
  expect(page.getByText('input_video')).toBeTruthy()
  expect(
    page.getByRole('link', { name: /上传图片、视频与音频/ })
  ).toHaveAttribute(
    'href',
    expect.stringContaining('/guide/assets?model=MiniMax-H3')
  )
  expect(page.getByRole('link', { name: /上传参考视频/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/guide/video-assets?model=MiniMax-H3')
  )
  expect(code()).toContain('"model": "MiniMax-H3"')
  expect(code()).toContain('"resolution": "768P"')
  expect(code()).toContain('"prompt"')
  expect(page.queryByText('4K')).toBeNull()
  expect(page.getByRole('link', { name: /查询视频进度/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/guide/video-status')
  )
  expect(page.queryByRole('button', { name: /images\/generations/ })).toBeNull()
  fireEvent.click(page.getByRole('button', { name: /\/v1\/responses/ }))
  expect(
    page.getByRole('link', { name: /用素材编号生成视频/ })
  ).toHaveAttribute('href', expect.stringContaining('#video-reference'))
  expect(page.getByRole('link', { name: /查询素材时长/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/guide/video-asset-info')
  )
  expect(code()).toContain('"input"')
  expect(code()).toContain('"background": true')
  expect(code()).not.toContain('"prompt"')
  expect(page.getByRole('link', { name: /按 ID 查询响应/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/guide/get-response')
  )
  expect(page.queryByRole('link', { name: /查询视频进度/ })).toBeNull()
  expect(page.getByRole('button', { name: '复制页面链接' })).toHaveAttribute(
    'data-value',
    expect.stringContaining('api=responses')
  )
})
it('carries a selected resolution and API across a shared link, then updates the sample when the resolution changes', () => {
  const page = show('/guide/models/happywan-prime?api=responses&resolution=4K')
  expect(page.getByRole('link', { name: /详情与定价/ })).toHaveAttribute(
    'href',
    '/pricing/happywan-prime?resolution=4K'
  )
  expect(page.getByRole('button', { name: '4K' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(page.getByRole('button', { name: '复制代码' })).toHaveAttribute(
    'data-value',
    expect.stringContaining('"resolution": "4K"')
  )
  fireEvent.click(page.getByRole('button', { name: '480P' }))
  expect(page.getByRole('button', { name: '复制代码' })).toHaveAttribute(
    'data-value',
    expect.stringContaining('"resolution": "480P"')
  )
  fireEvent.click(page.getByRole('button', { name: 'Python' }))
  expect(page.getByRole('button', { name: '复制代码' })).toHaveAttribute(
    'data-value',
    expect.stringContaining('requests.post')
  )
})
it('never introduces editing, video, or unrelated resolution options for a generation-only image model', () => {
  const page = show('/guide/models/qwen-image-3.0?api=videos&resolution=768P')
  const code = page
    .getByRole('button', { name: '复制代码' })
    .getAttribute('data-value')
  expect(code).toContain('/v1/images/generations')
  expect(code).toContain('"resolution": "1K"')
  expect(code).not.toContain('seconds')
  expect(page.queryByText('/v1/images/edits')).toBeNull()
  expect(page.queryByText('/v1/videos')).toBeNull()
  expect(page.queryByText('/v1/video-assets')).toBeNull()
  expect(page.queryByText('/v1/assets')).toBeNull()
})
it('gives namespaced chat models a canonical API guide and keeps the exact ID in examples', () => {
  const route = '/guide/models/provider%2Ftest-a'
  expect(availablePath(route)).toBe(true)
  expect(pageMeta(route).title).toContain('provider/test-a')
  const page = show(route)
  expect(page.getByRole('button', { name: '复制代码' })).toHaveAttribute(
    'data-value',
    expect.stringContaining('"model": "provider/test-a"')
  )
  expect(page.getByRole('link', { name: /详情与定价/ })).toHaveAttribute(
    'href',
    '/pricing/provider%2Ftest-a'
  )
  expect(page.getByRole('link', { name: /请求参数/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/guide/chat')
  )
})
it.each([
  '/guide/models/foo%2F..',
  '/guide/models/a%252Fb',
  '/guide/models/a/b',
  '/guide/models/%',
  '/guide/models/:model',
])('rejects invalid API guide URL %s', (path) => {
  expect(availablePath(path)).toBe(false)
})
it('does not turn unsupported or private paths into published calls', () => {
  const page = show('/guide/models/unknown')
  expect(page.queryByRole('button', { name: '复制代码' })).toBeNull()
  expect(page.getByRole('link', { name: /查询可用模型/ })).toHaveAttribute(
    'href',
    '/guide/list-models'
  )
  expect(page.queryByText(/upstream\.invalid/)).toBeNull()
})
it.each(['loading', 'blocked', 'error', 'absent'] as const)(
  'does not show stale requests when %s',
  (state) => {
    if (state === 'absent') inventory.entries = []
    else inventory[state] = true
    const page = show('/guide/models/MiniMax-H3')
    expect(page.queryByRole('button', { name: '复制代码' })).toBeNull()
    if (state === 'error') {
      fireEvent.click(page.getByRole('button', { name: '重新加载' }))
      expect(inventory.retry).toHaveBeenCalled()
    } else if (state === 'blocked') {
      expect(page.getByRole('link', { name: '登录' })).toHaveAttribute(
        'href',
        expect.stringContaining('redirect=')
      )
    } else expect(page.getByRole('status')).toBeInTheDocument()
  }
)

it('adds the selected channel only to explicit customer examples', () => {
  const model = guideModels(inventory.entries)[0]
  const api = modelAPIs(model, inventory.endpointMap)[0]
  for (const lang of ['cURL', 'Python', 'Node.js', 'PowerShell']) {
    expect(
      modelExample(lang, 'https://cloud.example', model, api, undefined, 21)
    ).toContain('X-CXY-Channel-ID')
    expect(
      modelExample(lang, 'https://cloud.example', model, api)
    ).not.toContain('X-CXY-Channel-ID')
  }
})

it('allows copying zero-config official examples immediately and pins X-CXY-Channel-ID when selected', () => {
  const price = inventory.entries.find((e) => e.id === 'happywan-prime')?.active
  if (!price) throw new Error('Missing test model')
  price.channels = [
    {
      configured: true,
      channel_id: 7,
      ratio: 0.54,
      source: 'legacy',
      price: { ...price, supported_endpoint_types: ['video'] },
    },
    {
      configured: true,
      channel_id: 12,
      ratio: 0.7,
      source: 'channel',
      price: { ...price, supported_endpoint_types: ['resp'] },
    },
  ]
  const page = show('/guide/models/happywan-prime?api=videos')
  expect(
    page.getByRole('button', { name: '复制代码' }).getAttribute('data-value')
  ).not.toContain('X-CXY-Channel-ID')
  expect(page.queryByRole('option', { name: /#12/ })).toBeNull()
  fireEvent.change(page.getByRole('combobox', { name: /Upstream channel/ }), {
    target: { value: '7' },
  })
  expect(
    page.getByRole('button', { name: '复制代码' }).getAttribute('data-value')
  ).toContain('X-CXY-Channel-ID: 7')
})

it('renders vendor-native endpoints, official env var fallbacks, and wan2.7-i2v image input payloads', () => {
  Object.assign(inventory.endpointMap, {
    'dashscope-video': {
      method: 'POST',
      path: '/api/v1/services/aigc/video-generation/video-synthesis',
    },
    'ark-video-generation': {
      method: 'POST',
      path: '/api/v3/contents/generations/tasks',
    },
    'minimax-video-v2': {
      method: 'POST',
      path: '/v2/video_generation',
    },
  })
  inventory.entries.push(
    ...catalog([
      {
        id: 99,
        model_name: 'wan2.7-i2v',
        supported_endpoint_types: ['dashscope-video', 'video'],
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ['default'],
        quota_type: 0,
      },
    ])
  )
  const page = show('/guide/models/wan2.7-i2v')
  expect(
    page.getByRole('button', { name: '复制完整接口地址' })
  ).toHaveAttribute(
    'data-value',
    'https://cloud.example/api/v1/services/aigc/video-generation/video-synthesis'
  )
  const curlSample =
    page.getByRole('button', { name: '复制代码' }).getAttribute('data-value') ??
    ''
  expect(curlSample).toContain('"model": "wan2.7-i2v"')
  expect(curlSample).toContain(
    '"img_url": "https://example.com/first-frame.png"'
  )
  expect(curlSample).toContain('X-DashScope-Async: enable')

  fireEvent.click(page.getByRole('button', { name: 'Python' }))
  const pySample =
    page.getByRole('button', { name: '复制代码' }).getAttribute('data-value') ??
    ''
  expect(pySample).toContain('DASHSCOPE_API_KEY')
  expect(pySample).toContain('os.environ["OPENAI_API_KEY"]')
  expect(page.getByText('callback_url')).toBeVisible()
})

it('switches between task creation, task status/list/download, and model query examples while omitting unsupported task deletion', () => {
  Object.assign(inventory.endpointMap, {
    'ark-video-generation': {
      method: 'POST',
      path: '/api/v3/contents/generations/tasks',
    },
    'minimax-video-v1': {
      method: 'POST',
      path: '/v1/video_generation',
    },
  })
  inventory.entries.push(
    ...catalog([
      {
        id: 100,
        model_name: 'doubao-seedance-2.5',
        supported_endpoint_types: ['ark-video-generation', 'video'],
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ['default'],
        quota_type: 0,
      },
    ])
  )
  const minimax = inventory.entries.find((e) => e.id === 'MiniMax-H3')?.active
  if (!minimax) throw new Error('Missing MiniMax-H3 fixture')
  minimax.supported_endpoint_types = ['minimax-video-v1', 'video']

  const arkPage = show('/guide/models/doubao-seedance-2.5')
  expect(arkPage.queryByRole('button', { name: /删除任务/ })).toBeNull()

  fireEvent.click(arkPage.getByRole('button', { name: '查询任务' }))
  expect(
    arkPage.getByRole('button', { name: '复制完整接口地址' })
  ).toHaveAttribute(
    'data-value',
    'https://cloud.example/api/v3/contents/generations/tasks/{task_id}'
  )
  expect(
    arkPage.getByRole('button', { name: '复制代码' }).getAttribute('data-value')
  ).toContain(
    'https://cloud.example/api/v3/contents/generations/tasks/${TASK_ID}'
  )

  fireEvent.click(arkPage.getByRole('button', { name: '任务列表' }))
  expect(
    arkPage.getByRole('button', { name: '复制完整接口地址' })
  ).toHaveAttribute(
    'data-value',
    'https://cloud.example/api/v3/contents/generations/tasks?page_num=1&page_size=20'
  )

  fireEvent.click(arkPage.getByRole('button', { name: '查询当前模型' }))
  expect(
    arkPage.getByRole('button', { name: '复制完整接口地址' })
  ).toHaveAttribute(
    'data-value',
    'https://cloud.example/v1/models/doubao-seedance-2.5'
  )

  fireEvent.click(arkPage.getByRole('button', { name: /\/v1\/videos/ }))
  fireEvent.click(arkPage.getByRole('button', { name: '下载视频' }))
  expect(
    arkPage.getByRole('button', { name: '复制代码' }).getAttribute('data-value')
  ).toContain('-o output.mp4')
  fireEvent.click(arkPage.getByRole('button', { name: 'Node.js' }))
  expect(
    arkPage.getByRole('button', { name: '复制代码' }).getAttribute('data-value')
  ).toContain('writeFile("output.mp4"')
})

it('omits single-segment model lookup and task polling on namespaced synchronous chat models', () => {
  const page = show('/guide/models/provider%2Ftest-a')
  expect(page.getByRole('button', { name: '发起请求' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(page.queryByRole('button', { name: '查询任务' })).toBeNull()
  expect(page.queryByRole('button', { name: '查询当前模型' })).toBeNull()
  expect(page.queryByRole('button', { name: /删除任务/ })).toBeNull()

  fireEvent.click(page.getByRole('button', { name: '查询模型列表' }))
  expect(
    page.getByRole('button', { name: '复制完整接口地址' })
  ).toHaveAttribute('data-value', 'https://cloud.example/v1/models')
})
