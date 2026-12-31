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
    if (api.slug === 'dashscope-video') {
      const span = spec.seconds ? `${spec.seconds.join('–')} 秒` : '5 秒'
      if (id === 'wan2.7-t2v') {
        hints.input =
          '百炼文生视频输入对象：{ prompt, negative_prompt? }；图生视频或首尾帧请选用 wan2.7-i2v。'
      } else if (id === 'wan2.7-i2v') {
        hints.input =
          '百炼图生视频输入对象：{ prompt, img_url / first_frame_url, last_frame_url?, negative_prompt? }，图片支持 HTTPS URL、data:image Base64 或 img_oss_ 素材编号。'
      } else {
        hints.input =
          '百炼官方输入对象：{ prompt, negative_prompt?, img_url / first_frame_url?, last_frame_url?, ref_images_url?, media? }，图片支持 HTTPS URL、data:image Base64 或 img_oss_ 素材编号。'
      }
      hints.parameters = `支持 resolution（${spec.levels.join(' / ')}）或宽*高 size、duration（${span}）、ratio（${spec.ratios.join(' / ')}），可选 audio、shot_type、prompt_extend、seed、watermark、callback_url。`
      keys.add('callback_url')
    } else if (
      api.slug === 'dashscope-image' ||
      api.slug === 'dashscope-image-async'
    ) {
      hints.input =
        '百炼官方多模态 messages：[{ role: "user", content: [{ image? }, { text }] }]，参考图支持 HTTPS URL、data:image/<png|jpeg|webp>;base64 或 img_oss_ 素材编号。'
      hints.parameters = `支持 size（1024*1024 / 2048*2048 或 ${spec.levels.join(' / ')}）、n（1–${spec.maxOutputs}）、negative_prompt、prompt_extend、seed、watermark。`
      if (api.slug === 'dashscope-image-async') keys.add('callback_url')
    } else if (api.slug === 'ark-video') {
      const arkLevels = spec.levels.map((l) => l.toLowerCase()).join(' / ')
      const arkDefault = spec.defaultResolution.toLowerCase()
      hints.content =
        '火山方舟官方 content 多模态数组：支持 text（含 --rs/--dur/--rt/--wm/--seed/--cf/--fps 后缀参数）、image_url（HTTPS URL、data:image Base64 或 img_ 素材编号）、video_url、audio_url。'
      hints.resolution = `${arkLevels}，默认 ${arkDefault}。`
      if (spec.seconds) {
        hints.duration = `${spec.seconds.join('–')} 秒，示例为 5 秒。`
      }
      keys
        .add('generate_audio')
        .add('return_last_frame')
        .add('camera_fixed')
        .add('seed')
        .add('watermark')
        .add('callback_url')
      if (spec.formats.includes('MOV')) keys.add('output_format')
    } else if (api.slug === 'minimax-video-v2') {
      hints.content =
        'MiniMax 官方 content 多模态数组：支持 text 提示词及 image_url（HTTPS URL、data:image Base64 或 img_oss_ 素材编号）、video_url、audio_url。'
      if (spec.seconds) {
        hints.duration = `${spec.seconds.join('–')} 秒，示例为 5 秒。`
        if (id === 'minimax-h3-fast') {
          hints.duration += ' 选择 15 秒时按 14 秒计费。'
          keys.add('seed')
        }
      }
      keys.add('aigc_watermark').add('prompt_optimizer').add('callback_url')
    } else if (api.slug === 'minimax-video-v1') {
      if (spec.seconds) {
        hints.duration = `${spec.seconds.join('–')} 秒，示例为 6 秒。`
      }
      keys
        .add('first_frame_image')
        .add('last_frame_image')
        .add('subject_reference')
        .add('prompt_optimizer')
        .add('callback_url')
      if (id === 'minimax-h3-fast') keys.add('seed')
    }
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
        id.startsWith('wan2.7') ||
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

export type ChannelCapabilityNote = {
  channel: string
  capability: string
  recommendation: string
}

export function channelCapabilityNotes(id: string): ChannelCapabilityNote[] {
  const lower = id.trim().toLowerCase()
  if (
    lower === 'wan3.0-video' ||
    lower === 'wan3.0-video-prime' ||
    lower === 'wan3.0'
  ) {
    const rows: ChannelCapabilityNote[] = [
      {
        channel: '通道 #3（高速优选通道）',
        capability:
          '支持 480P / 720P / 1080P、4–30 秒及 16:9、9:16、4:3、3:4、1:1、adaptive 画幅，支持 data:image Base64 内联图片与 HTTPS callback_url 异步回调；不支持 21:9 超宽画幅。',
        recommendation: '常规画幅可将 API Key 绑定通道 #3 或保持自动匹配通道。',
      },
      {
        channel: '通道 #8（超宽画幅通道）',
        capability:
          '支持 480P / 720P / 1080P，额外支持 21:9 超宽画幅与最多 20 个多模态参考素材（10 图、5 视频、5 音频）。',
        recommendation:
          '需要 21:9 画幅时可将 API Key 绑定通道 #8（自动匹配 Key 在请求 21:9 时也会自动命中 #8）。',
      },
    ]
    if (lower !== 'wan3.0-video-prime') {
      rows.push({
        channel: '通道 #10（标准扩展通道）',
        capability:
          '支持 480P / 720P / 1080P、2–30 秒、21:9 与 adaptive 画幅。',
        recommendation: '可在控制台将 API Key 绑定通道 #10 锁定调用。',
      })
    }
    return rows
  }
  if (
    lower === 'wan2.7' ||
    lower === 'wan2.7-t2v' ||
    lower === 'wan2.7-i2v' ||
    lower.startsWith('happyhorse-')
  ) {
    return [
      {
        channel: '通道 #3（高速优选通道）',
        capability:
          '完整兼容阿里云百炼官方 /api/v1/services/aigc/video-generation/video-synthesis 与 image2video/video-synthesis（文生 wan2.7-t2v、图生 wan2.7-i2v），支持 720P / 1080P、4–15 秒、data:image Base64 内联图片及 HTTPS callback_url 异步回调。',
        recommendation:
          '可将百炼官方 dashscope SDK 的 base_http_api_url 指向 https://chaoxinyun.com/api/v1 免改代码直接调用。',
      },
    ]
  }
  if (lower === 'doubao-seedance-2.0-lite' || lower === 'seedance-2.0-lite') {
    return [
      {
        channel: '通道 #3（高速优选通道）',
        capability:
          '兼容火山方舟官方 POST /api/v3/contents/generations/tasks，支持 480P / 720P / 1080P 与 4–15 秒，支持 data:image Base64 内联图、vid_oss_ 素材编号与 HTTPS callback_url。',
        recommendation:
          '直接使用火山方舟 SDK（base_url 指向 https://chaoxinyun.com/api/v3）与标准模型 ID doubao-seedance-2.0-lite 调用。',
      },
    ]
  }
  if (
    lower === 'doubao-seedance-2.5' ||
    lower === 'doubao-seedance-2-5-260628' ||
    lower === 'seedance-2-5' ||
    lower === 'tcs-seedance-2.5'
  ) {
    return [
      {
        channel: '通道 #11（官方全规格通道）',
        capability:
          '原生火山方舟 v3 链路，支持 480P / 720P / 1080P / 4K、4–30 秒（含自动时长 -1）、MP4 / MOV 输出、ratio: "adaptive"、return_last_frame、camera_fixed、data:image Base64 内联图片与 HTTPS callback_url。',
        recommendation:
          '使用 4K / MOV / adaptive / 首尾帧全规格时，推荐将 API Key 绑定通道 #11。',
      },
      {
        channel: '通道 #9（标准视频通道）',
        capability:
          '支持 480P / 720P / 1080P / 4K、4–30 秒、固定画幅比例（16:9、9:16、1:1、4:3、3:4、21:9）与 MP4 格式；不支持 ratio: "adaptive"、MOV 与 return_last_frame。',
        recommendation:
          '常规固定画幅 MP4 生成可将 API Key 绑定通道 #9；若误传不支持规格，网关会在预扣费前返回 HTTP 400（0 扣费）。',
      },
      {
        channel: '通道 #6（专线兼容通道）',
        capability:
          '支持 480P / 720P / 1080P / 4K、5–30 秒与 MP4 输出；不支持 4 秒时长、自动时长 -1 与 MOV 输出。',
        recommendation: '5–30 秒标准 MP4 任务可将 API Key 绑定通道 #6。',
      },
    ]
  }
  if (lower.includes('seedance')) {
    const rows: ChannelCapabilityNote[] = [
      {
        channel: '通道 #11（官方全规格通道）',
        capability:
          '原生火山方舟 v3 链路，完整支持 ratio: "adaptive"、return_last_frame、camera_fixed、frames_per_second、data:image Base64 内联图片与 HTTPS callback_url。',
        recommendation:
          '推荐在控制台将 API Key 绑定通道 #11 或使用自动匹配通道。',
      },
    ]
    if (
      lower === 'doubao-seedance-2.0' ||
      lower === 'doubao-seedance-2-0-260128' ||
      lower === 'seedance-2-0'
    ) {
      rows.push({
        channel: '通道 #9（标准视频通道）',
        capability:
          '支持 480P / 720P / 1080P / 4K、4–15 秒、固定画幅与 MP4 输出；不支持 adaptive 与 return_last_frame。',
        recommendation: '固定画幅 MP4 生成可将 API Key 绑定通道 #9。',
      })
    }
    return rows
  }
  if (lower === 'minimax-h3' || lower === 'minimax-h3-fast') {
    return [
      {
        channel: '通道 #5（标准视频通道）',
        capability:
          '完整兼容 MiniMax 官方 /v2/video_generation 与 /v1/video_generation（支持 data:image Base64 内联参考图与 HTTPS callback_url 回调）；当前开放 768P 分辨率与 5–15 秒时长，暂不支持 2K 分辨率与 4 秒时长（MiniMax-H3-Fast 支持 16:9 / 9:16 画幅与 seed，15 秒按 14 秒优惠计费）；参考图前 5 张免输入费（第 6–9 张按张计费），参考视频按秒计入输入时长。',
        recommendation:
          '请使用 768P 与 5–15 秒（传入不支持规格将在预扣费前直接拒绝，0 扣费）；传入参考视频时建议优先使用 vid_oss_ 素材编号以按实测秒数预扣。',
      },
    ]
  }
  if (
    lower === 'qwen-image-3.0' ||
    lower === 'qwen-image-2.0-pro' ||
    lower === 'qwen-image-2.0' ||
    lower === 'wan2.7-image'
  ) {
    return [
      {
        channel: '通道 #3（高速优选通道）',
        capability:
          '支持阿里云百炼官方同步生图接口 /api/v1/services/aigc/multimodal-generation/generation（wan2.7-image 另支持异步接口与 callback_url），分辨率 1K / 2K / 4K，单次生成 n=1–4 张；参考图全面支持 HTTPS URL、data:image/<png|jpeg|webp>;base64 内联（≤10 MiB）与 img_oss_ 素材编号（不支持 stream 流式图文混排）。',
        recommendation:
          '可直接将百炼 dashscope SDK 的 base_http_api_url 指向 https://chaoxinyun.com/api/v1 免改代码调用。',
      },
    ]
  }
  if (lower === 'happywan' || lower === 'happywan-prime') {
    return [
      {
        channel: '通道 #2（官方原生通道）',
        capability:
          '阿里云百炼原生链路，支持 2–45 秒时长与视频编辑/续写（duration: -1、ratio: "adaptive"）；happywan-prime 额外支持 4K 与 4K HDR（4K 仅支持 MP4）。',
        recommendation: '直接使用百炼官方 dashscope SDK 或 HTTP 接口调用。',
      },
    ]
  }
  return []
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
    case 'dashscope-video': {
      const dashScopeInput: Record<string, string> = { prompt }
      if (id.toLowerCase() === 'wan2.7-i2v') {
        dashScopeInput.img_url = 'https://example.com/first-frame.png'
      }
      return {
        model: id,
        input: dashScopeInput,
        parameters: {
          resolution: media?.resolution ?? '720P',
          duration: Number(media?.seconds ?? 5),
          ratio: media?.ratio ?? '16:9',
        },
      }
    }
    case 'dashscope-image': {
      const dashScopeSizes: Record<string, string> = {
        '2K': '2048*2048',
        '4K': '3840*2160',
      }
      return {
        model: id,
        input: {
          messages: [
            {
              role: 'user',
              content: [{ text: prompt }],
            },
          ],
        },
        parameters: {
          size: (resolution && dashScopeSizes[resolution]) || '1024*1024',
          n: 1,
        },
      }
    }
    case 'dashscope-image-async': {
      const asyncTiers: Record<string, string> = { '2K': '2K', '4K': '4K' }
      return {
        model: id,
        input: {
          messages: [
            {
              role: 'user',
              content: [{ text: prompt }],
            },
          ],
        },
        parameters: {
          size: (resolution && asyncTiers[resolution]) || '1K',
          n: 1,
        },
      }
    }
    case 'ark-video':
      return {
        model: id,
        content: [{ type: 'text', text: prompt }],
        resolution: String(media?.resolution ?? '720P').toLowerCase(),
        duration: Number(media?.seconds ?? 5),
        ratio: media?.ratio ?? '16:9',
      }
    case 'minimax-video-v2':
      return {
        model: id,
        content: [{ type: 'text', text: prompt }],
        resolution: '768P',
        duration: Number(media?.seconds ?? 5),
        ratio: media?.ratio ?? '16:9',
      }
    case 'minimax-video-v1':
      return {
        model: id,
        prompt,
        resolution: '768P',
        duration: Number(media?.seconds ?? 6),
      }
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
      if (id.toLowerCase() === 'wan2.7-i2v') {
        return {
          model: id,
          prompt,
          image_url: 'https://example.com/first-frame.png',
          ...media,
        }
      }
      return { model: id, prompt, ...media }
    case 'responses':
      if (spec || model.kind === 'video' || model.kind === 'image') {
        if (id.toLowerCase() === 'wan2.7-i2v') {
          return {
            model: id,
            input: [
              {
                role: 'user',
                content: [
                  {
                    type: 'input_image',
                    image_url: 'https://example.com/first-frame.png',
                  },
                  { type: 'input_text', text: prompt },
                ],
              },
            ],
            background: true,
            stream: false,
            ...mediaFields,
          }
        }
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

export type ModelOperationKey =
  | 'submit'
  | 'query-task'
  | 'list-tasks'
  | 'download-video'
  | 'retrieve-file'
  | 'query-model'
  | 'list-models'

type OperationVarSpec =
  | {
      kind: 'path'
      prefix: string
      suffix?: string
      sample: string
      sh: string
      py: string
      js: string
      ps: string
    }
  | {
      kind: 'query'
      basePath: string
      param: string
      sample: string
      sh: string
      py: string
      js: string
      ps: string
    }

export type ModelOperation = {
  key: ModelOperationKey
  labelKey: string
  zhLabel: string
  method: 'POST' | 'GET'
  displayPath: string
  hint?: string
  isBinaryDownload?: boolean
  varSpec?: OperationVarSpec
}

const vendorEnvMap: Record<string, string> = {
  'dashscope-video': 'DASHSCOPE_API_KEY',
  'dashscope-image': 'DASHSCOPE_API_KEY',
  'dashscope-image-async': 'DASHSCOPE_API_KEY',
  'ark-video': 'ARK_API_KEY',
  'minimax-video-v2': 'MINIMAX_API_KEY',
  'minimax-video-v1': 'MINIMAX_API_KEY',
}

type AuthDescriptor = {
  key: string
  prefix: string
  env: string
  vendorEnv?: string
  extraHeaders: Record<string, string>
}

function resolveAuthDescriptor(apiSlug: string): AuthDescriptor {
  const extraHeaders: Record<string, string> = {}
  let key = 'Authorization'
  let prefix = 'Bearer '
  if (apiSlug === 'messages') {
    key = 'x-api-key'
    prefix = ''
    extraHeaders['anthropic-version'] = '2023-06-01'
  } else if (apiSlug === 'gemini') {
    key = 'x-goog-api-key'
    prefix = ''
  }
  return {
    key,
    prefix,
    env: 'OPENAI_API_KEY',
    vendorEnv: vendorEnvMap[apiSlug],
    extraHeaders,
  }
}

function isAsyncTaskProtocol(model: GuideModel, api: ModelAPI): boolean {
  if (
    api.slug === 'dashscope-video' ||
    api.slug === 'dashscope-image-async' ||
    api.slug === 'ark-video' ||
    api.slug === 'minimax-video-v2' ||
    api.slug === 'minimax-video-v1' ||
    api.slug === 'videos'
  ) {
    return true
  }
  if (api.slug === 'responses') {
    return (
      Boolean(mediaFormat(model.id)) ||
      model.kind === 'video' ||
      model.kind === 'image'
    )
  }
  return false
}

// Return only operations backed by active gateway routes for this model and
// protocol. Unimplemented operations (such as task deletion) are omitted.
export function modelOperations(
  model: GuideModel,
  api: ModelAPI
): ModelOperation[] {
  const asyncTask = isAsyncTaskProtocol(model, api)
  const submitLabelKey = asyncTask ? 'Create task' : 'Send request'
  const submitZhLabel = asyncTask ? '创建任务' : '发起请求'
  const list: ModelOperation[] = [
    {
      key: 'submit',
      labelKey: submitLabelKey,
      zhLabel: submitZhLabel,
      method: 'POST',
      displayPath: modelPath(api, model.id),
    },
  ]

  if (api.slug === 'dashscope-video' || api.slug === 'dashscope-image-async') {
    list.push({
      key: 'query-task',
      labelKey: 'Query task',
      zhLabel: '查询任务',
      method: 'GET',
      displayPath: '/api/v1/tasks/{task_id}',
      hint: '阿里云百炼异步任务查询：将 task_id 替换为创建任务返回的 output.task_id',
      varSpec: {
        kind: 'path',
        prefix: '/api/v1/tasks/',
        sample: 'task_example_id',
        sh: 'TASK_ID',
        py: 'task_id',
        js: 'taskId',
        ps: 'taskId',
      },
    })
  } else if (api.slug === 'ark-video') {
    list.push(
      {
        key: 'query-task',
        labelKey: 'Query task',
        zhLabel: '查询任务',
        method: 'GET',
        displayPath: '/api/v3/contents/generations/tasks/{task_id}',
        hint: '火山方舟视频任务查询：将 task_id 替换为创建任务返回的 id',
        varSpec: {
          kind: 'path',
          prefix: '/api/v3/contents/generations/tasks/',
          sample: 'cgt-example-task-id',
          sh: 'TASK_ID',
          py: 'task_id',
          js: 'taskId',
          ps: 'taskId',
        },
      },
      {
        key: 'list-tasks',
        labelKey: 'List tasks',
        zhLabel: '任务列表',
        method: 'GET',
        displayPath:
          '/api/v3/contents/generations/tasks?page_num=1&page_size=20',
        hint: '火山方舟视频任务列表分页查询（支持 page_num、page_size、filter.status、filter.model）',
      }
    )
  } else if (api.slug === 'minimax-video-v2') {
    list.push({
      key: 'query-task',
      labelKey: 'Query task',
      zhLabel: '查询任务',
      method: 'GET',
      displayPath: '/v2/query/video_generation/{task_id}',
      hint: 'MiniMax v2 视频任务查询：将 task_id 替换为创建任务返回的 id，完成后从 task.content.url 下载视频',
      varSpec: {
        kind: 'path',
        prefix: '/v2/query/video_generation/',
        sample: 'task_example_id',
        sh: 'TASK_ID',
        py: 'task_id',
        js: 'taskId',
        ps: 'taskId',
      },
    })
  } else if (api.slug === 'minimax-video-v1') {
    list.push(
      {
        key: 'query-task',
        labelKey: 'Query task',
        zhLabel: '查询任务',
        method: 'GET',
        displayPath: '/v1/query/video_generation?task_id={task_id}',
        hint: 'MiniMax 海螺 v1 任务查询：状态为 Success 后记录返回的 file_id',
        varSpec: {
          kind: 'query',
          basePath: '/v1/query/video_generation',
          param: 'task_id',
          sample: 'task_example_id',
          sh: 'TASK_ID',
          py: 'task_id',
          js: 'taskId',
          ps: 'taskId',
        },
      },
      {
        key: 'retrieve-file',
        labelKey: 'Retrieve file URL',
        zhLabel: '获取下载链接',
        method: 'GET',
        displayPath: '/v1/files/retrieve?file_id={file_id}',
        hint: 'MiniMax 海螺 v1 获取视频下载链接：传入查询任务返回的 file_id，读取 file.download_url',
        varSpec: {
          kind: 'query',
          basePath: '/v1/files/retrieve',
          param: 'file_id',
          sample: 'file_example_id',
          sh: 'FILE_ID',
          py: 'file_id',
          js: 'fileId',
          ps: 'fileId',
        },
      }
    )
  } else if (api.slug === 'videos') {
    list.push(
      {
        key: 'query-task',
        labelKey: 'Query task',
        zhLabel: '查询任务',
        method: 'GET',
        displayPath: '/v1/videos/{task_id}',
        hint: 'OpenAI 视频任务状态查询：将 task_id 替换为创建任务返回的 id',
        varSpec: {
          kind: 'path',
          prefix: '/v1/videos/',
          sample: 'task_example_id',
          sh: 'TASK_ID',
          py: 'task_id',
          js: 'taskId',
          ps: 'taskId',
        },
      },
      {
        key: 'list-tasks',
        labelKey: 'List tasks',
        zhLabel: '任务列表',
        method: 'GET',
        displayPath: '/v1/videos?limit=20',
        hint: '查询当前密钥创建的 OpenAI 视频任务列表（支持 limit、after、order）',
      },
      {
        key: 'download-video',
        labelKey: 'Download video',
        zhLabel: '下载视频',
        method: 'GET',
        displayPath: '/v1/videos/{task_id}/content',
        hint: '任务状态为 completed 后下载生成的视频文件并保存为 output.mp4',
        isBinaryDownload: true,
        varSpec: {
          kind: 'path',
          prefix: '/v1/videos/',
          suffix: '/content',
          sample: 'task_example_id',
          sh: 'TASK_ID',
          py: 'task_id',
          js: 'taskId',
          ps: 'taskId',
        },
      }
    )
  } else if (api.slug === 'responses' && asyncTask) {
    list.push({
      key: 'query-task',
      labelKey: 'Query task',
      zhLabel: '查询任务',
      method: 'GET',
      displayPath: '/v1/responses/{response_id}',
      hint: '按响应 ID 查询后台任务状态：将 response_id 替换为创建响应返回的 resp_ 编号',
      varSpec: {
        kind: 'path',
        prefix: '/v1/responses/',
        sample: 'resp_example_id',
        sh: 'RESPONSE_ID',
        py: 'response_id',
        js: 'responseId',
        ps: 'responseId',
      },
    })
  }

  if (!model.id.includes('/') && api.slug !== 'gemini') {
    list.push({
      key: 'query-model',
      labelKey: 'Query model',
      zhLabel: '查询当前模型',
      method: 'GET',
      displayPath: `/v1/models/${encodeURIComponent(model.id)}`,
      hint: `查询模型 ${model.id} 的基础元数据`,
    })
  }

  const listModelsPath = api.slug === 'gemini' ? '/v1beta/models' : '/v1/models'
  list.push({
    key: 'list-models',
    labelKey: 'List models',
    zhLabel: '查询模型列表',
    method: 'GET',
    displayPath: listModelsPath,
    hint: '查询当前 API Key 可访问的全部模型列表',
  })

  return list
}

function formatMultilineCurl(firstLine: string, args: string[]): string {
  const lines = [firstLine, ...args.map((arg) => `  ${arg}`)]
  return lines
    .map((line, index) => (index < lines.length - 1 ? `${line} \\` : line))
    .join('\n')
}

function isSafeDoubleQuotedUrlPart(value: string): boolean {
  return /^[a-zA-Z0-9._~:/?#[\]@!$&()*+,;=%{}-]*$/.test(value)
}

function modelGetExample(
  language: string,
  origin: string,
  api: ModelAPI,
  operation: ModelOperation
): string {
  const auth = resolveAuthDescriptor(api.slug)
  const hint = operation.hint
  const varSpec = operation.varSpec

  if (language === 'Python') {
    const pyKeyExpr = auth.vendorEnv
      ? `(os.environ.get("${auth.vendorEnv}") or os.environ["${auth.env}"])`
      : `os.environ["${auth.env}"]`
    const lines: string[] = []
    if (hint) lines.push(`# ${hint}`)
    if (varSpec?.kind === 'path') {
      lines.push('import os, requests', 'from urllib.parse import quote', '')
      lines.push(`${varSpec.py} = ${JSON.stringify(varSpec.sample)}`)
    } else {
      lines.push('import os, requests', '')
      if (varSpec?.kind === 'query') {
        lines.push(`${varSpec.py} = ${JSON.stringify(varSpec.sample)}`)
      }
    }
    if (Object.keys(auth.extraHeaders).length > 0) {
      lines.push(`headers = ${JSON.stringify(auth.extraHeaders)}`)
      lines.push(`headers["${auth.key}"] = "${auth.prefix}" + ${pyKeyExpr}`)
    } else {
      lines.push(`headers = {"${auth.key}": "${auth.prefix}" + ${pyKeyExpr}}`)
    }
    const timeout = operation.isBinaryDownload ? 180 : 60
    if (varSpec?.kind === 'path') {
      const prefix = JSON.stringify(origin + varSpec.prefix).slice(1, -1)
      const suffix = varSpec.suffix
        ? JSON.stringify(varSpec.suffix).slice(1, -1)
        : ''
      lines.push(
        `url = f"${prefix}{quote(${varSpec.py}, safe='')}${suffix}"`,
        `response = requests.get(url, headers=headers, timeout=${timeout})`
      )
    } else if (varSpec?.kind === 'query') {
      lines.push(
        `response = requests.get(`,
        `    ${JSON.stringify(origin + varSpec.basePath)},`,
        '    headers=headers,',
        `    params={${JSON.stringify(varSpec.param)}: ${varSpec.py}},`,
        `    timeout=${timeout},`,
        ')'
      )
    } else {
      lines.push(
        `response = requests.get(${JSON.stringify(origin + operation.displayPath)}, headers=headers, timeout=${timeout})`
      )
    }
    lines.push('response.raise_for_status()')
    if (operation.isBinaryDownload) {
      lines.push(
        'with open("output.mp4", "wb") as f:',
        '    f.write(response.content)',
        'print("Saved output.mp4")'
      )
    } else {
      lines.push('print(response.json())')
    }
    return lines.join('\n')
  }

  if (language === 'Node.js') {
    const nodeKeyExpr = auth.vendorEnv
      ? `(process.env.${auth.vendorEnv} ?? process.env.${auth.env})`
      : `process.env.${auth.env}`
    const lines: string[] = []
    if (hint) lines.push(`// ${hint}`)
    if (operation.isBinaryDownload) {
      lines.push('import { writeFile } from "node:fs/promises"', '')
    }
    let urlExpr = JSON.stringify(origin + operation.displayPath)
    if (varSpec?.kind === 'path') {
      lines.push(`const ${varSpec.js} = ${JSON.stringify(varSpec.sample)}`)
      const baseLiteral = JSON.stringify(origin + varSpec.prefix)
      const suffixPart = varSpec.suffix
        ? ` + ${JSON.stringify(varSpec.suffix)}`
        : ''
      urlExpr = `${baseLiteral} + encodeURIComponent(${varSpec.js})${suffixPart}`
    } else if (varSpec?.kind === 'query') {
      lines.push(
        `const ${varSpec.js} = ${JSON.stringify(varSpec.sample)}`,
        `const params = new URLSearchParams({ ${varSpec.param}: ${varSpec.js} })`
      )
      urlExpr = `${JSON.stringify(`${origin + varSpec.basePath}?`)} + params.toString()`
    }
    lines.push(
      `const response = await fetch(${urlExpr}, {`,
      '  headers: {',
      ...Object.entries(auth.extraHeaders).map(
        ([k, v]) => `    "${k}": "${v}",`
      ),
      `    "${auth.key}": "${auth.prefix}" + ${nodeKeyExpr},`,
      '  },',
      '})',
      'if (!response.ok) throw new Error(await response.text())'
    )
    if (operation.isBinaryDownload) {
      lines.push(
        'await writeFile("output.mp4", new Uint8Array(await response.arrayBuffer()))',
        'console.log("Saved output.mp4")'
      )
    } else {
      lines.push('console.log(await response.json())')
    }
    return lines.join('\n')
  }

  if (language === 'PowerShell') {
    const lines: string[] = []
    if (hint) lines.push(`# ${hint}`)
    if (varSpec) {
      lines.push(`$${varSpec.ps} = ${ps(varSpec.sample)}`)
    }
    lines.push(
      `$headers = @{ "${auth.key}" = "${auth.prefix}$env:${auth.env}" }`
    )
    for (const [k, v] of Object.entries(auth.extraHeaders)) {
      lines.push(`$headers["${k}"] = "${v}"`)
    }
    if (varSpec?.kind === 'path') {
      const suffixPart = varSpec.suffix ? ` + ${ps(varSpec.suffix)}` : ''
      lines.push(
        `$uri = ${ps(origin + varSpec.prefix)} + [Uri]::EscapeDataString($${varSpec.ps})${suffixPart}`
      )
    } else if (varSpec?.kind === 'query') {
      lines.push(
        `$uri = ${ps(`${origin + varSpec.basePath}?${varSpec.param}=`)} + [Uri]::EscapeDataString($${varSpec.ps})`
      )
    } else {
      lines.push(`$uri = ${ps(origin + operation.displayPath)}`)
    }
    if (operation.isBinaryDownload) {
      lines.push(
        "Invoke-WebRequest -Method Get -Uri $uri -Headers $headers -OutFile 'output.mp4'"
      )
    } else {
      lines.push(
        '$result = Invoke-RestMethod -Method Get -Uri $uri -Headers $headers',
        '$result | ConvertTo-Json -Depth 32'
      )
    }
    return lines.join('\n')
  }

  const headerArgs = [
    `-H "${auth.key}: ${auth.prefix}$${auth.env}"`,
    ...Object.entries(auth.extraHeaders).map(([k, v]) => `-H "${k}: ${v}"`),
  ]
  const curlFlags = operation.isBinaryDownload
    ? 'curl -sSL --fail-with-body -o output.mp4'
    : 'curl -sS --fail-with-body'
  const prefixLines: string[] = []
  if (hint) prefixLines.push(`# ${hint}`)

  if (varSpec?.kind === 'path') {
    prefixLines.push(`${varSpec.sh}=${shell(varSpec.sample)}`)
    const rawPrefix = origin + varSpec.prefix
    const rawSuffix = varSpec.suffix ?? ''
    const urlArg =
      isSafeDoubleQuotedUrlPart(rawPrefix) &&
      isSafeDoubleQuotedUrlPart(rawSuffix)
        ? `"${rawPrefix}\${${varSpec.sh}}${rawSuffix}"`
        : `${shell(rawPrefix)}"$${varSpec.sh}"${rawSuffix ? shell(rawSuffix) : ''}`
    return [
      ...prefixLines,
      formatMultilineCurl(`${curlFlags} ${urlArg}`, headerArgs),
    ].join('\n')
  }

  if (varSpec?.kind === 'query') {
    prefixLines.push(`${varSpec.sh}=${shell(varSpec.sample)}`)
    return [
      ...prefixLines,
      formatMultilineCurl(
        `${curlFlags} -G ${shell(origin + varSpec.basePath)}`,
        [`--data-urlencode "${varSpec.param}=\${${varSpec.sh}}"`, ...headerArgs]
      ),
    ].join('\n')
  }

  return [
    ...prefixLines,
    formatMultilineCurl(
      `${curlFlags} ${shell(origin + operation.displayPath)}`,
      headerArgs
    ),
  ].join('\n')
}

export function modelOperationExample(
  language: string,
  origin: string,
  model: GuideModel,
  api: ModelAPI,
  operation: ModelOperation,
  resolution?: string,
  channelID?: number
): string {
  if (operation.key === 'submit') {
    return modelExample(language, origin, model, api, resolution, channelID)
  }
  return modelGetExample(language, origin, api, operation)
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
  const auth = resolveAuthDescriptor(api.slug)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...auth.extraHeaders,
  }
  if (api.slug === 'dashscope-video' || api.slug === 'dashscope-image-async') {
    headers['X-DashScope-Async'] = 'enable'
  }
  if (channelID && Number.isSafeInteger(channelID) && channelID > 0) {
    headers['X-CXY-Channel-ID'] = String(channelID)
  }
  const { key, prefix, env, vendorEnv } = auth
  const vendorHintMap: Record<string, string> = {
    'dashscope-video': `阿里云百炼官方异步协议：提交后轮询 GET ${origin}/api/v1/tasks/{output.task_id}`,
    'dashscope-image': `阿里云百炼官方同步生图协议（dashscope.base_http_api_url = "${origin}/api/v1"）`,
    'dashscope-image-async': `阿里云百炼官方异步生图协议：提交后轮询 GET ${origin}/api/v1/tasks/{output.task_id}`,
    'ark-video': `火山引擎方舟 Ark v3 官方协议（Ark(base_url="${origin}/api/v3")）：轮询 GET ${origin}/api/v3/contents/generations/tasks/{id}`,
    'minimax-video-v2': `MiniMax 官方 v2 视频协议：提交后轮询 GET ${origin}/v2/query/video_generation/{task_id}`,
    'minimax-video-v1': `MiniMax 海螺 v1 协议：查询 GET ${origin}/v1/query/video_generation?task_id=... 后调 /v1/files/retrieve`,
  }
  const vendorHint = vendorHintMap[api.slug]
  if (language === 'Python') {
    const pyKeyExpr = vendorEnv
      ? `(os.environ.get("${vendorEnv}") or os.environ["${env}"])`
      : `os.environ["${env}"]`
    return [
      ...(vendorHint ? [`# ${vendorHint}`] : []),
      'import json, os, requests',
      '',
      `headers = ${JSON.stringify(headers)}`,
      `headers["${key}"] = "${prefix}" + ${pyKeyExpr}`,
      `body = json.loads(r"""${body}""")`,
      `response = requests.post(${JSON.stringify(endpoint)}, headers=headers, json=body, timeout=180)`,
      'response.raise_for_status()',
      'print(response.json())',
    ].join('\n')
  }
  if (language === 'Node.js') {
    const nodeKeyExpr = vendorEnv
      ? `(process.env.${vendorEnv} ?? process.env.${env})`
      : `process.env.${env}`
    return [
      ...(vendorHint ? [`// ${vendorHint}`] : []),
      `const response = await fetch(${JSON.stringify(endpoint)}, {`,
      `  method: "POST",`,
      '  headers: {',
      ...Object.entries(headers).map(([k, v]) => `    "${k}": "${v}",`),
      `    "${key}": "${prefix}" + ${nodeKeyExpr},`,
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
