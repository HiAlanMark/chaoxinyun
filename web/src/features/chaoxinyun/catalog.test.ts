import { describe, expect, it } from 'vitest'

import type { PricingModel } from '@/features/pricing/types'

import { catalog, filterCatalog, groupByProvider } from './catalog'
import { exampleFor, sdkNames } from './examples'

const local: PricingModel = {
  id: 1,
  model_name: 'qwen3-0.6b-local',
  enable_groups: ['default'],
  completion_ratio: 1,
  quota_type: 0,
  model_ratio: 0,
}

describe('Connected model library', () => {
  it('never invents a callable model or a price when no channel is available', () => {
    const entries = catalog([])
    expect(entries).toEqual([])
    expect(entries.every((e) => !e.id && !e.active)).toBe(true)
    expect(filterCatalog(entries, 'live', '')).toEqual([])
  })

  it('puts configured models first and preserves the exact identifier and zero ratio', () => {
    const entries = catalog([local])
    expect(entries[0]).toMatchObject({
      kind: 'chat',
      name: local.model_name,
      id: local.model_name,
      active: local,
    })
    expect(filterCatalog(entries, 'live', ' QWEN3-0.6B-LOCAL ')).toEqual([
      entries[0],
    ])
    expect(filterCatalog(entries, 'chat', 'Qwen')).toHaveLength(1)
    expect(filterCatalog(entries, 'image', 'Qwen')).toHaveLength(0)
  })

  it('groups actual model IDs by provider and intersects provider, type and text', () => {
    const data = catalog([
      local,
      { ...local, model_name: 'qwen-image' },
      { ...local, model_name: 'claude-sonnet' },
      local,
    ])
    expect(
      groupByProvider(data).map((row) => [row.brand, row.entries.length])
    ).toEqual([
      ['Qwen', 2],
      ['Anthropic', 1],
    ])
    expect(
      filterCatalog(data, 'image', 'image', 'Qwen').map((row) => row.id)
    ).toEqual(['qwen-image'])
    expect(filterCatalog(data, 'all', 'claude', 'Qwen')).toEqual([])
  })

  it('accepts custom vendors and uses endpoint information to classify unknown models', () => {
    const [entry] = catalog([
      {
        ...local,
        model_name: 'custom/any-v2',
        vendor_name: 'Provider',
        supported_endpoint_types: ['openai-embeddings'],
      },
    ])
    expect(entry.kind).toEqual('embedding')
    expect(filterCatalog([entry], 'embedding', 'provid')).toEqual([entry])
    expect(filterCatalog([entry], 'image', '')).toEqual([])
  })

  it.each([
    ['happywan', 'Alibaba Cloud', 'video'],
    ['wan3.0', 'Alibaba Cloud', 'video'],
    ['wan3.0-video-prime', 'Alibaba Cloud', 'video'],
    ['wan2.7-image', 'Alibaba Cloud', 'image'],
    ['happyhorse-1.1', 'Alibaba Cloud', 'video'],
    ['MiniMax-H3', 'MiniMax', 'video'],
    ['minimax-h3-fast', 'MiniMax', 'video'],
    ['minimax/minimax-m3.1-flash', 'MiniMax', 'chat'],
    ['zai-org/glm-5.3-flashX', 'Z.ai', 'chat'],
    ['tcs-seedance-2-5-bety', 'ByteDance', 'video'],
    ['doubao-seedance-2-0-mini-260616-betydance', 'ByteDance', 'video'],
    ['doubao-seedance-2-5-flash-261115', 'ByteDance', 'video'],
    ['doubao-seedance-2-0-fast-260128', 'ByteDance', 'video'],
  ])(
    'classifies the published model %s without changing its ID',
    (id, brand, kind) => {
      const [entry] = catalog([{ ...local, model_name: id }])
      expect(entry).toMatchObject({ id, brand, kind })
      expect(entry.logo).toBeTruthy()
    }
  )

  it('only lists connected Yike models, with their real IDs and media types', () => {
    const images = [
      'Wonder-Image-Pro',
      'Wonder-Image-2.5-Pro',
      'Wonder-Image-2.5-Fast',
      'Wonder-Image-2',
    ]
    const videos = [
      'Wonder-Ultra',
      'Wonder-Ultra-Flash',
      'Wonder-Pro',
      'Wonder-Standard',
      'Wonder-Select-Standard',
      'Wonder-Select-Prime',
      'WonderVSR-Pro',
    ]
    const models = [...images, ...videos].map((model_name) => ({
      ...local,
      model_name,
    }))
    const entries = catalog(models)
    expect(entries).toHaveLength(models.length)
    expect(filterCatalog(entries, 'image', '').map((m) => m.id)).toEqual(images)
    expect(filterCatalog(entries, 'video', '').map((m) => m.id)).toEqual(videos)
    expect(filterCatalog(entries, 'chat', '')).toEqual([])
    expect(groupByProvider(entries).map((g) => g.brand)).toEqual([
      '阿里云万镜一刻',
    ])
    expect(entries.every((m) => m.logo === 'AlibabaCloud.Color')).toBe(true)
    expect(catalog([models[0]])).toEqual([entries[0]])
    expect(catalog([{ ...local, model_name: 'wonderland' }])[0].brand).toBe('')
  })

  it.each([
    ['gpt-image-1', 'image'],
    ['whisper-1', 'audio'],
    ['text-embedding-3-small', 'embedding'],
    ['veo-3', 'video'],
    ['custom-image-to-video-pro', 'video'],
    ['deepseek-chat', 'chat'],
  ])('classifies %s', (model_name, kind) => {
    expect(catalog([{ ...local, model_name }])[0].kind).toBe(kind)
  })
})

describe('API examples', () => {
  const base = 'https://example.org/v1'
  const id = "team's/model"
  it.each(sdkNames)(
    'uses the current address and an environment variable for %s',
    (sdk) => {
      const code = exampleFor(sdk, base, local.model_name, '你好')
      expect(code).toContain('OPENAI_API_KEY')
      expect(code).toContain(base)
      expect(code).toContain(local.model_name)
      expect(code).toContain('你好')
      expect(code).not.toContain('sk-')
    }
  )
  it('quotes single and double quotes for the target language', () => {
    expect(exampleFor('PowerShell', base, id, "don't")).toContain(
      "team''s/model"
    )
    const curl = exampleFor('cURL', base, id, "don't")
    expect(curl).toContain("--data-binary @- <<'JSON'")
    expect(
      JSON.parse(curl.split("<<'JSON'\n")[1].split('\nJSON')[0])
    ).toMatchObject({
      model: id,
      messages: [{ role: 'user', content: "don't" }],
    })
    for (const sdk of ['Python', 'Node.js'] as const) {
      expect(exampleFor(sdk, base, 'model"v2', 'hello')).toContain('model\\"v2')
    }
  })
})
