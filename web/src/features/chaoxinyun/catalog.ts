import type { PricingModel } from '@/features/pricing/types'

export type Category = 'chat' | 'image' | 'video' | 'embedding' | 'audio'

type Family = {
  match: RegExp
  brand: string
  logo: string
  kind: Category
  name: string
  hint: string
}

export type CatalogEntry = Omit<Family, 'match'> & {
  id?: string
  active?: PricingModel
}

const yikeImages = /^Wonder-Image-(?:2|Pro|2\.5-(?:Pro|Fast))$/i
const yikeVideos =
  /^Wonder-(?:Ultra(?:-Flash)?|Pro|Standard|Select-(?:Standard|Prime))$/i
const yikeEnhancement = /^WonderVSR-Pro$/i
const aliyunVideo =
  /^(?:happywan(?:-prime)?|wan3\.0(?:-video(?:-prime)?)?|wan2\.7|happyhorse-1\.[01])$/i
const minimaxVideo = /^minimax-h3(?:-fast)?$/i
const seedanceVideo =
  /^(?:tcs-seedance-(?:2\.[05]|2-5-bety)|seedance-2-[05]|doubao-seedance-2-(?:0-260128|5-260628))$/i

export function mediaTask(modelName: string) {
  if (
    aliyunVideo.test(modelName) ||
    minimaxVideo.test(modelName) ||
    seedanceVideo.test(modelName)
  ) {
    return 'video-generation'
  }
  if (
    /^(?:qwen-image-(?:3\.0|2\.0(?:-pro)?)|wan2\.7-image)$/i.test(modelName)
  ) {
    return 'image'
  }
  return yikeTask(modelName)
}

export function yikeTask(modelName: string) {
  if (yikeImages.test(modelName)) return 'image'
  if (yikeVideos.test(modelName)) return 'video'
  if (yikeEnhancement.test(modelName)) return 'enhancement'
}

// The reference library is kept separate from the live channel inventory.
// An example never provides a model ID, endpoint setting or price to a client.
const families: Family[] = [
  {
    match: yikeImages,
    brand: '阿里云万镜一刻',
    logo: 'AlibabaCloud.Color',
    kind: 'image',
    name: 'Wonder Image',
    hint: 'Create and edit images with text instructions',
  },
  {
    match: yikeVideos,
    brand: '阿里云万镜一刻',
    logo: 'AlibabaCloud.Color',
    kind: 'video',
    name: 'Wonder',
    hint: 'Create motion from a prompt or a still image',
  },
  {
    match: yikeEnhancement,
    brand: '阿里云万镜一刻',
    logo: 'AlibabaCloud.Color',
    kind: 'video',
    name: 'WonderVSR',
    hint: 'Increase video resolution and restore fine details',
  },
  {
    match: aliyunVideo,
    brand: 'Alibaba Cloud',
    logo: 'AlibabaCloud.Color',
    kind: 'video',
    name: 'HappyWan · Wan',
    hint: 'Create motion from a prompt or a still image',
  },
  {
    match: /^wan2\.7-image$/i,
    brand: 'Alibaba Cloud',
    logo: 'AlibabaCloud.Color',
    kind: 'image',
    name: 'Wan Image',
    hint: 'Create and edit images with text instructions',
  },
  {
    match: minimaxVideo,
    brand: 'MiniMax',
    logo: 'Minimax.Color',
    kind: 'video',
    name: 'MiniMax H3',
    hint: 'Generate video clips from scene descriptions',
  },
  {
    match: /^(?:minimax\/)?minimax-m3/i,
    brand: 'MiniMax',
    logo: 'Minimax.Color',
    kind: 'chat',
    name: 'MiniMax M3',
    hint: 'Reasoning, code generation and technical Q&A',
  },
  {
    match: /deepseek/i,
    brand: 'DeepSeek',
    logo: 'DeepSeek.Color',
    kind: 'chat',
    name: 'DeepSeek',
    hint: 'Reasoning, code generation and technical Q&A',
  },
  {
    match: /claude|anthropic/i,
    brand: 'Anthropic',
    logo: 'Claude.Color',
    kind: 'chat',
    name: 'Claude',
    hint: 'Long document analysis, writing and code review',
  },
  {
    match: /gpt-image|dall-e/i,
    brand: 'OpenAI',
    logo: 'OpenAI',
    kind: 'image',
    name: 'GPT Image',
    hint: 'Create and edit images with text instructions',
  },
  {
    match: /text-embedding/i,
    brand: 'OpenAI',
    logo: 'OpenAI',
    kind: 'embedding',
    name: 'OpenAI Embeddings',
    hint: 'Convert documents into searchable vectors',
  },
  {
    match: /whisper|^tts-|gpt.*(audio|tts|transcribe)/i,
    brand: 'OpenAI',
    logo: 'OpenAI',
    kind: 'audio',
    name: 'OpenAI Audio',
    hint: 'Speech recognition and voice applications',
  },
  {
    match: /gpt|^o[134](-|$)|openai/i,
    brand: 'OpenAI',
    logo: 'OpenAI',
    kind: 'chat',
    name: 'GPT',
    hint: 'General conversation, tool calling and coding',
  },
  {
    match: /imagen|gemini.*image|nano-banana/i,
    brand: 'Google',
    logo: 'Gemini.Color',
    kind: 'image',
    name: 'Gemini Image',
    hint: 'Generate images and refine them over multiple turns',
  },
  {
    match: /gemini/i,
    brand: 'Google',
    logo: 'Gemini.Color',
    kind: 'chat',
    name: 'Gemini',
    hint: 'Understand text, images and documents together',
  },
  {
    match: /qwen.*image/i,
    brand: 'Qwen',
    logo: 'Qwen.Color',
    kind: 'image',
    name: 'Qwen Image',
    hint: 'Design illustrations and text-rich posters',
  },
  {
    match: /qwen.*(embedding|rerank)/i,
    brand: 'Qwen',
    logo: 'Qwen.Color',
    kind: 'embedding',
    name: 'Qwen Embedding',
    hint: 'Multilingual retrieval for knowledge bases',
  },
  {
    match: /qwen|qwq/i,
    brand: 'Qwen',
    logo: 'Qwen.Color',
    kind: 'chat',
    name: 'Qwen',
    hint: 'Chinese and English conversation, summaries and Q&A',
  },
  {
    match: /kimi|moonshot/i,
    brand: 'Moonshot AI',
    logo: 'Kimi.Color',
    kind: 'chat',
    name: 'Kimi',
    hint: 'Extract key facts from long documents',
  },
  {
    match: /^(?:zai-org\/)?glm|zhipu/i,
    brand: 'Z.ai',
    logo: 'Zhipu.Color',
    kind: 'chat',
    name: 'GLM',
    hint: 'Build assistants for knowledge work and programming',
  },
  {
    match: /kling/i,
    brand: 'Kling AI',
    logo: 'Kling.Color',
    kind: 'video',
    name: 'Kling',
    hint: 'Create motion from a prompt or a still image',
  },
  {
    match: /veo/i,
    brand: 'Google',
    logo: 'Gemini.Color',
    kind: 'video',
    name: 'Veo',
    hint: 'Generate video clips from scene descriptions',
  },
  {
    match: /seedance/i,
    brand: 'ByteDance',
    logo: 'Doubao.Color',
    kind: 'video',
    name: 'Seedance',
    hint: 'Turn storyboards into short videos',
  },
  {
    match: /minimax.*(speech|audio)|^speech-/i,
    brand: 'MiniMax',
    logo: 'Minimax.Color',
    kind: 'audio',
    name: 'MiniMax Speech',
    hint: 'Read text aloud in expressive voices',
  },
]

function inferKind(
  name: string,
  endpoints: string[],
  fallback: Category
): Category {
  const input = [name, ...endpoints].join(' ')
  if (/embedding|rerank/i.test(input)) return 'embedding'
  if (/image|flux|seedream|midjourney/i.test(input)) return 'image'
  if (/video|sora|wanx|i2v|t2v/i.test(input)) return 'video'
  if (/tts|audio|asr|speech|whisper/i.test(input)) return 'audio'
  return fallback
}

export function catalog(models: PricingModel[]): CatalogEntry[] {
  const seen = new Set<string>()
  return models
    .filter(({ model_name: id }) => {
      if (!id?.trim() || seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map((model) => {
      const id = model.model_name
      const f = families.find((entry) => entry.match.test(id))
      const kind = inferKind(
        id,
        model.supported_endpoint_types || [],
        f?.kind ?? 'chat'
      )
      const local = id === 'qwen3-0.6b-local'
      const familyHint = f?.kind === kind ? f.hint : ''
      return {
        name: local ? 'Qwen3-0.6B' : id,
        brand: model.vendor_name?.trim() || f?.brand || '',
        logo: model.icon || model.vendor_icon || f?.logo || '',
        kind,
        id,
        active: model,
        hint: local
          ? 'Local inference for chat, short summaries and API testing'
          : familyHint,
      }
    })
}
// Compatibility notes belong to the handbook, never to the live catalog.
export const documentedFamilies: CatalogEntry[] = families

export function groupByProvider(entries: CatalogEntry[]) {
  const providers = new Map<string, CatalogEntry[]>()
  for (const entry of entries) {
    const group = providers.get(entry.brand)
    if (group) group.push(entry)
    else providers.set(entry.brand, [entry])
  }
  return Array.from(providers, ([brand, rows]) => ({
    brand,
    entries: rows,
  })).sort((a, b) => Number(!a.brand) - Number(!b.brand))
}

export function filterCatalog(
  entries: CatalogEntry[],
  category: string,
  query: string,
  provider?: string
): CatalogEntry[] {
  const term = query.trim().toLowerCase()
  return entries.filter((entry) => {
    if (!entry.active || (provider !== undefined && provider !== entry.brand)) {
      return false
    }
    if (!['all', 'live'].includes(category) && category !== entry.kind) {
      return false
    }
    return [entry.name, entry.brand, entry.id].some((value) =>
      value?.toLowerCase().includes(term)
    )
  })
}
