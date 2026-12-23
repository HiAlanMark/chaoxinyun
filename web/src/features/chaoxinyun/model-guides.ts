import type { PricingData, PricingModel } from '@/features/pricing/types'
import {
  modelChapterMeta,
  guideModelID,
  modelGuideURL,
  modelPricingURL,
} from '@/lib/site-pages'

import flows from '../../../../router/cxy_model_guides.json'
import type { CatalogEntry } from './catalog'
import { mediaFormat, mediaParameters } from './formats'
import { type Chapter, handbook } from './handbook'
import type { Inventory } from './index'

export type GuideModel = CatalogEntry & { id: string; active: PricingModel }
type Endpoints = PricingData['supported_endpoint']
export type ModelAPI = Chapter & { method: string; path: string }

const byPath = new Map(
  handbook
    .filter((doc): doc is ModelAPI => doc.method === 'POST' && !!doc.path)
    .map((doc) => [doc.path, doc])
)

// Use the paths published for this model. A provider name, media profile or
// similar ID does not grant additional interfaces.
export function modelAPIs(model: GuideModel, map: Endpoints = {}) {
  const apis = new Set<ModelAPI>()
  for (const type of model.active.supported_endpoint_types ?? []) {
    const endpoint = Object.hasOwn(map, type) ? map[type] : undefined
    if (!endpoint?.path || (endpoint.method && endpoint.method !== 'POST')) {
      continue
    }
    const doc = byPath.get(endpoint.path)
    if (doc) apis.add(doc)
  }
  return [...apis].sort(
    (a, b) => Number(a.slug === 'responses') - Number(b.slug === 'responses')
  )
}

export function guideModels(
  entries: CatalogEntry[] = [],
  map?: Endpoints,
  query = ''
) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const live = entries.filter(
    (item): item is GuideModel =>
      !!item.active &&
      !!item.id &&
      guideModelID(modelGuideURL(item.id)) === item.id
  )
  if (!words.length) return live
  return live
    .filter((item) => {
      const searchable = [
        item.id,
        item.name,
        item.brand,
        item.active.tags,
        ...(mediaFormat(item.id)?.levels ?? []),
        ...(item.active.supported_endpoint_types ?? []),
        ...modelAPIs(item, map).flatMap((doc) => [
          doc.path,
          doc.title,
          doc.slug,
        ]),
      ]
        .join(' ')
        .toLowerCase()
      return words.every((w) => searchable.includes(w))
    })
    .sort(
      (a, b) =>
        Number(b.id.toLowerCase() === query.trim().toLowerCase()) -
        Number(a.id.toLowerCase() === query.trim().toLowerCase())
    )
}

export function modelPath(api: ModelAPI, id: string) {
  return api.path.replace('{model}', () => encodeURIComponent(id))
}

export function selectionURL(
  model: GuideModel,
  apis: ModelAPI[],
  api?: ModelAPI,
  level?: string
) {
  return modelGuideURL(model.id, {
    api: api !== apis[0] ? api?.slug : undefined,
    resolution:
      level !== mediaFormat(model.id)?.defaultResolution ? level : undefined,
  })
}

// Preserve only an unambiguous operation and an explicitly searched output
// level. Neither the raw search string nor a different model's options travel.
export function modelDestinations(
  model: GuideModel,
  map: Endpoints | undefined,
  query: string
) {
  const apis = modelAPIs(model, map)
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const level = mediaFormat(model.id)?.levels.find((value) =>
    words.includes(value.toLowerCase())
  )
  const match = apis.find((api) =>
    words.some(
      (word) =>
        word === api.path.toLowerCase() ||
        word === api.slug ||
        word === api.title.toLowerCase()
    )
  )
  return {
    href: selectionURL(model, apis, match, level),
    pricing: modelPricingURL(model.id, level),
    links: apis.map((api) => ({
      title: api.title,
      path: modelPath(api, model.id),
      href: selectionURL(model, apis, api, level),
    })),
  }
}

export function referenceURL(
  model: string,
  api: ModelAPI,
  level?: string,
  slug = api.slug
) {
  const query = new URLSearchParams({ model, api: api.slug })
  if (level) query.set('resolution', level)
  return `/guide/${slug}?${query}`
}

// Model-specific links may also point to e.g. a result download or polling
// article. Never reflect a search string as a model ID or a return address.
export function articleContext(
  page: Chapter | undefined,
  inventory: Inventory,
  search: string
) {
  const args = new URLSearchParams(search)
  const id = args.get('model')
  if (!id || !page) return
  const entry = publishedModels(inventory).find((m) => m.id === id)
  if (!entry) return
  const apis = modelAPIs(entry, inventory.endpointMap)
  const api = apis.find((a) => a.slug === (args.get('api') || page.slug))
  if (!api) return
  const spec = mediaFormat(id)
  const level =
    spec?.levels.find((value) => value === args.get('resolution')) ??
    spec?.defaultResolution
  const flow = modelFlow(entry, api, level)
  const direct = api.slug === page.slug
  if (!direct && !flow.links.some((link) => link.slug === page.slug)) return
  const url = selectionURL(entry, apis, api, level)
  const request = direct
    ? modelExample('cURL', '{{origin}}', entry, api, level)
    : ''
  return {
    id,
    url,
    href: referenceURL(id, api, level, page.slug),
    request,
    requiresChannel: direct && entry.active.channels?.some((o) => o.configured),
    endpoint: direct ? modelPath(api, id) : page.path,
  }
}

type Flow = { summary: string; fields: string[]; links: string[][] }
export function modelFlow(model: GuideModel, api: ModelAPI, level?: string) {
  const spec = mediaFormat(model.id)
  const route = Object.hasOwn(flows, api.slug)
    ? (flows as Record<string, Flow>)[api.slug]
    : undefined
  const isMedia = model.kind === 'video' || model.kind === 'image'
  const flow = api.slug === 'responses' && !isMedia ? undefined : route
  const all = api.sections.find((s) => s.id === 'fields')?.table?.slice(1) ?? []
  const fields =
    flow?.fields ?? all.filter((row) => row[2] === '是').map((row) => row[0])
  const id = model.id.toLowerCase()
  const hints: Record<string, string> = {
    model: model.id,
    prompt: '描述希望生成的内容。使用参考素材时，请说明素材的用途。',
  }
  const keys = new Set(['model', ...fields])
  if (!spec) {
    for (const key of ['resolution', 'seconds', 'ratio', 'n']) keys.delete(key)
  } else {
    hints.resolution = `${spec.levels.join(' / ')}，默认 ${spec.defaultResolution}。`
    hints.ratio = spec.ratios.join('、')
    if (spec.seconds) {
      if (api.slug === 'responses' || api.slug === 'videos') {
        keys.add('input_video')
      }
      hints.seconds = `${spec.seconds.join('–')} 秒，示例为 5 秒。`
      if (id === 'minimax-h3-fast') {
        hints.seconds += ' 选择 15 秒时按 14 秒计费。'
      }
      if (id.startsWith('happywan')) {
        keys
          .add('media')
          .add('reference_task_type')
          .add('generate_audio')
          .add('watermark')
        if (id === 'happywan-prime') {
          keys.add('dynamic_range')
          hints.dynamic_range = '4K 可用 hdr，4K 仅支持 MP4。'
        }
      } else if (id === 'wan3.0') {
        keys
          .add('media')
          .add('generate_audio')
          .add('seed')
          .add('prompt_extend')
          .add('watermark')
      } else if (id.startsWith('minimax-h3')) {
        keys.add('media').add('input_reference')
        if (id.endsWith('-fast')) keys.add('seed')
      } else if (id.includes('seedance')) {
        keys
          .add('media')
          .add('content')
          .add('seed')
          .add('generate_audio')
          .add('watermark')
      } else if (
        id.startsWith('wan3.0-video') ||
        id === 'wan2.7' ||
        id.startsWith('happyhorse-')
      ) {
        keys.add('medias').add('job_type').add('enable_audio')
      }
      if (spec.formats.includes('MOV')) {
        keys.add('output_format')
        hints.output_format =
          id === 'happywan-prime' && level === '4K'
            ? 'mp4'
            : spec.formats.join(' / ').toLowerCase()
      }
    } else keys.delete('seconds')
    if (spec.maxOutputs > 1) {
      keys.add('n')
      hints.n = `每次 1–${spec.maxOutputs} ${spec.seconds ? '条视频' : '张图片'}。`
    } else keys.delete('n')
  }
  const params = all
    .filter(([key]) => keys.has(key))
    .map(([key, type, required, detail]) => [
      key,
      type,
      required,
      hints[key] ?? detail,
    ])
  const links = (flow?.links ?? [])
    .filter(([slug, fragment]) => {
      if (
        slug === 'assets' ||
        slug === 'asset-info' ||
        slug === 'video-assets' ||
        slug === 'video-asset-info' ||
        fragment === 'video-reference' ||
        fragment === 'video-assets'
      ) {
        return Boolean(spec?.seconds)
      }
      return true
    })
    .map(([slug, fragment, title]) => {
      const chapter = handbook.find((page) => page.slug === slug)
      return {
        slug,
        title,
        fragment,
        path: chapter?.path,
        method: chapter?.method,
      }
    })
  return { params, links, summary: flow?.summary ?? api.summary }
}

export function requestPayload(
  model: GuideModel,
  api: ModelAPI,
  resolution?: string
) {
  const id = model.id
  const spec = mediaFormat(id)
  const media = mediaParameters(id, resolution)
  const prompt =
    model.kind === 'video'
      ? '镜头从湖岸缓慢推向晨雾中的小舟，柳枝在画面左侧轻轻摆动。'
      : '为咖啡店绘制横版开业插画，清晨阳光照在木桌与白瓷杯上，右侧留白。'
  const text = '请用一句话介绍自己。'
  const messages = [{ role: 'user', content: text }]
  const videoEnhancement = /^wonderVSR-pro$/i.test(id)
  const mediaFields = videoEnhancement
    ? {
        input_video: 'oss://your-bucket/your-prefix/video.mp4',
        target_short_edge: 1080,
      }
    : media
  switch (api.slug) {
    case 'chat':
      return { model: id, messages, max_tokens: 128 }
    case 'messages':
      return { model: id, messages, max_tokens: 128 }
    case 'completions':
      return { model: id, prompt: text, max_tokens: 128 }
    case 'images':
      return { model: id, prompt, ...media, n: 1 }
    case 'image-edits':
      return {
        model: id,
        prompt,
        image: 'https://example.com/source.png',
        ...media,
        n: 1,
      }
    case 'videos':
      if (videoEnhancement) return { model: id, ...mediaFields }
      return { model: id, prompt, ...media }
    case 'responses':
      if (spec || model.kind === 'video' || model.kind === 'image') {
        return {
          model: id,
          input: prompt,
          background: true,
          stream: false,
          ...mediaFields,
        }
      }
      return { model: id, input: text }
    case 'embeddings':
      return { model: id, input: '如何接入模型服务？' }
    case 'rerank':
      return {
        model: id,
        query: '如何创建密钥？',
        documents: ['在控制台创建 API 密钥。', '前往财务中心查看余额。'],
        top_n: 1,
      }
    case 'gemini':
      return { contents: [{ role: 'user', parts: [{ text }] }] }
    case 'speech':
      return
    case 'moderations':
      return { model: id, input: '今天的天气很好。' }
  }
}

// Only send credentials to the configured HTTPS origin and a handbook route.
// JSON is literal data even if a model ID contains shell metacharacters.
function shell(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`
}
function ps(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}
export function modelExample(
  language: string,
  origin: string,
  model: GuideModel,
  api: ModelAPI,
  resolution?: string,
  channelID?: number
) {
  const payload = requestPayload(model, api, resolution)
  if (!payload) return ''
  const body = JSON.stringify(payload, null, 2)
  const path = modelPath(api, model.id)
  const endpoint = origin + path
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (channelID && Number.isSafeInteger(channelID) && channelID > 0) {
    headers['X-CXY-Channel-ID'] = String(channelID)
  }
  if (
    language === 'cURL' &&
    !channelID &&
    model.active.channels?.some((o) => o.configured)
  ) {
    headers['X-CXY-Channel-ID'] =
      '${CHANNEL_ID:?Choose a channel in model pricing}'
  }
  let key = 'Authorization'
  let prefix = 'Bearer '
  if (api.slug === 'messages') {
    key = 'x-api-key'
    prefix = ''
    headers['anthropic-version'] = '2023-06-01'
  } else if (api.slug === 'gemini') {
    key = 'x-goog-api-key'
    prefix = ''
  }
  const env = 'OPENAI_API_KEY'
  if (language === 'Python') {
    return [
      'import json, os, requests',
      '',
      `headers = ${JSON.stringify(headers)}`,
      `headers["${key}"] = "${prefix}" + os.environ["${env}"]`,
      `body = json.loads(r"""${body}""")`,
      `response = requests.post(${JSON.stringify(endpoint)}, headers=headers, json=body, timeout=180)`,
      'response.raise_for_status()',
      'print(response.json())',
    ].join('\n')
  }
  if (language === 'Node.js') {
    return [
      `const response = await fetch(${JSON.stringify(endpoint)}, {`,
      `  method: "POST",`,
      '  headers: {',
      ...Object.entries(headers).map(([k, v]) => `    "${k}": "${v}",`),
      `    "${key}": "${prefix}" + process.env.${env},`,
      '  },',
      `  body: JSON.stringify(${body.replaceAll('\n', '\n  ')}),`,
      '})',
      'if (!response.ok) throw new Error(await response.text())',
      'console.log(await response.json())',
    ].join('\n')
  }
  if (language === 'PowerShell') {
    return [
      `$headers = @{ "${key}" = "${prefix}$env:${env}" }`,
      ...Object.entries(headers)
        .filter(([k]) => k !== 'Content-Type')
        .map(([k, v]) => `$headers["${k}"] = "${v}"`),
      `$body = ${ps(body)}`,
      `$result = Invoke-RestMethod -Method Post -Uri ${ps(endpoint)} -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))`,
      '$result | ConvertTo-Json -Depth 32',
    ].join('\n')
  }
  return [
    `curl -sS --fail-with-body ${shell(endpoint)} \\`,
    `  -H "${key}: ${prefix}$${env}" \\`,
    ...Object.entries(headers).map(([k, v]) => `  -H "${k}: ${v}" \\`),
    "  --data-binary @- <<'JSON'",
    body,
    'JSON',
  ].join('\n')
}
export function modelChapter(id: string): Chapter {
  return {
    ...modelChapterMeta(id),
    slug: `models/${encodeURIComponent(id)}`,
    sections: [
      { id: 'endpoints', title: '可用接口' },
      { id: 'request', title: '调用示例' },
      { id: 'parameters', title: '常用参数' },
      { id: 'results', title: '获取结果' },
    ],
  }
}

export function publishedModels(inventory: Inventory) {
  if (
    !inventory.enabled ||
    inventory.loading ||
    inventory.blocked ||
    inventory.error
  ) {
    return []
  }
  return guideModels(inventory.entries)
}
