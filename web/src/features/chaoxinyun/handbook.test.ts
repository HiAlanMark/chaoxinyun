import { describe, expect, it } from 'vitest'

import profiles from '../../../../router/cxy_formats.json'
import spec from '../../../public/cxy/openapi.json'
import {
  apiGroups,
  documentURL,
  handbook,
  searchHandbook,
  matchURL,
  parameterID,
} from './handbook'

type Schema = {
  properties?: Record<string, { description?: string }>
  required?: string[]
}

describe('customer-facing API contracts', () => {
  it('documents direct provider selection alongside model-based uploads', () => {
    const { MediaUpload, VideoAssetUpload } = spec.components.schemas
    expect(MediaUpload.required).not.toContain('model')
    expect(MediaUpload.anyOf).toEqual([
      { required: ['provider'] },
      { required: ['model'] },
    ])
    for (const schema of [MediaUpload, VideoAssetUpload]) {
      expect(schema.properties.provider.enum).toEqual(['oss', 'tos'])
      expect(schema.properties.model.description).toContain('按型号分配存储')
    }
  })
  it('documents unlimited upload-ticket issuance and capacity-based limits', () => {
    for (const path of ['/v1/assets', '/v1/video-assets'] as const) {
      const { responses, description } = spec.paths[path].post
      expect(responses['409'].description).toContain('media_capacity')
      expect(responses).not.toHaveProperty('429')
      expect(description).toContain('上传地址申请次数不设上限')
      expect(description).toContain('剩余空间')
      const article = handbook.find((p) => p.path === path)
      expect(JSON.stringify(article)).toContain('申请次数不设上限')
      expect(JSON.stringify(article)).toContain('每次申请对应一个文件')
      expect(JSON.stringify(article)).toContain('剩余空间')
      expect(JSON.stringify(article)).not.toContain('最多申请')
    }
    const generic = spec.paths['/v1/assets'].post
    expect(generic.description).not.toContain('余额约束')
    expect(generic.description).toContain('不要求账户有正余额')
    expect(generic.responses['403'].description).not.toContain('可用余额')
    const compatibility = spec.paths['/v1/video-assets'].post
    expect(compatibility.description).toContain('可用余额')
    expect(compatibility.description).toContain('余额约束')
    expect(compatibility.responses['403'].description).toContain('余额')
    // Detail reads keep their independent request-frequency protection.
    expect(
      spec.paths['/v1/assets/{id}'].get.responses['429'].headers
    ).toHaveProperty('Retry-After')
    expect(
      spec.paths['/v1/video-assets/{id}'].get.responses['429'].headers
    ).toHaveProperty('Retry-After')
    const assets = handbook.find((p) => p.slug === 'assets')
    const limits = assets?.sections.find((section) => section.id === 'limits')
    expect(JSON.stringify(limits)).toContain('0.25 元/GB')
    expect(JSON.stringify(limits)).toContain('申请上传、直传和平台校验免费')
    expect(JSON.stringify(limits)).toContain('上游生成完成并返回结果后')
    expect(JSON.stringify(limits)).toContain('24 小时')
    expect(JSON.stringify(limits)).toContain('1 GB 限制当前占用量')
    expect(
      JSON.stringify(handbook.find((p) => p.slug === 'video-assets'))
    ).toContain('0.50 元/GB')
  })
  it('accepts typed library IDs on video reference fields', () => {
    const schemas = spec.components.schemas
    const video = new RegExp(schemas.VideoMedia.properties.url.pattern)
    const yike = new RegExp(schemas.MediaReference.properties.url.pattern)
    for (const [prefix, ext] of [
      ['img', 'png'],
      ['vid', 'mp4'],
      ['aud', 'wav'],
    ]) {
      const suffix = `1800000000_0123456789abcdef0123456789abcdef.${ext}`
      expect(video.test(`${prefix}_${suffix}`)).toBe(true)
      expect(yike.test(`${prefix}_${suffix}`)).toBe(false)
      expect(yike.test(`${prefix}_oss_${suffix}`)).toBe(true)
    }
    expect(
      video.test('img_1800000000_0123456789abcdef0123456789abcdef.mp4')
    ).toBe(false)
  })
  it('documents headers, download checks and form examples alongside the JSON fields', () => {
    for (const page of handbook.filter((item) => item.method)) {
      if (page.slug === 'artifact-content') continue
      const headers =
        page.sections.find((section) => section.id === 'auth')?.table ?? []
      expect(
        headers.some(([name]) =>
          ['Authorization', 'x-api-key', 'x-goog-api-key'].includes(name)
        ),
        page.slug
      ).toBe(true)
      if (page.method === 'POST') {
        expect(
          headers.some(([name]) => name === 'Content-Type'),
          page.slug
        ).toBe(true)
      }
    }
    expect(
      spec.paths['/v1/images/generations'].post.requestBody.content
    ).not.toHaveProperty(['multipart/form-data'])
    for (const slug of ['image-edits', 'videos']) {
      const code =
        handbook
          .find((p) => p.slug === slug)
          ?.sections.find((s) => s.id === 'form')?.code ?? ''
      expect(code, slug).toContain('--form-string')
      expect(code).toContain('$OPENAI_API_KEY')
    }
    for (const [slug, term, hash] of [
      ['video-content', 'If-Range', 'headers-If-Range'],
      ['chat-options', 'stop_regex', 'sample-stop_regex'],
      [
        'chat-options',
        'return_related_questions',
        'compat-return_related_questions',
      ],
    ]) {
      const article = handbook.find((p) => p.slug === slug)
      expect(article && matchURL(article, term)).toBe(`/guide/${slug}#${hash}`)
    }
  })
  it('lists every documented body field with a type, requirement, and usage guidance on its endpoint', () => {
    const schemas: Record<string, Schema> = spec.components.schemas as Record<
      string,
      Schema
    >
    for (const [path, operation] of Object.entries(spec.paths)) {
      if (!('post' in operation)) continue
      const article = handbook.find((p) => p.path === path)
      const fields = article?.sections.find((s) => s.id === 'fields')?.table
      for (const { schema } of Object.values(
        operation.post.requestBody.content
      )) {
        const name = schema.$ref.replace('#/components/schemas/', '')
        for (const [key, prop] of Object.entries(
          schemas[name].properties ?? {}
        )) {
          const hint = `${path} ${key}`
          const row = fields?.find(([field]) => field === key)
          expect(row, hint).toBeDefined()
          expect(row?.[1], hint).toBeTruthy()
          expect(row?.[2], hint).toBeTruthy()
          if (schemas[name].required?.includes(key)) {
            expect(row?.[2], hint).toBe('是')
          }
          expect(row?.[3]?.length, hint).toBeGreaterThan(6)
          expect(prop.description, hint).toBeTruthy()
        }
      }
    }
  })
  it('describes real media submissions, asynchronous recovery and all outputs', () => {
    const schemas = spec.components.schemas
    for (const field of [
      'media',
      'medias',
      'reference_task_type',
      'job_type',
      'seed',
      'enable_audio_removal',
      'generate_audio',
    ]) {
      expect(schemas.CxyVideo.properties).toHaveProperty(field)
    }
    expect(schemas.ImageGenerationRequest.required).toContain('model')
    expect(schemas.ImageGenerationRequest.properties).not.toHaveProperty(
      'quality'
    )
    expect(schemas.ImageEditRequest.properties).toHaveProperty(
      'prompt_extend_mode'
    )
    expect(schemas.ResponsesRequest.properties).toHaveProperty('background')
    expect(schemas.ResponsesResponse.properties).toHaveProperty('metadata')
    expect(schemas.OpenAIVideo.properties).toHaveProperty('outputs')
    for (const path of [
      '/v1/tasks/{task_id}',
      '/v1/tasks/{task_id}/artifacts',
      '/v1/tasks/{task_id}/artifacts/{artifact_key}/content',
    ]) {
      expect(spec.paths).toHaveProperty([path])
      expect(handbook.find((p) => p.path === path)?.method).toBe('GET')
    }
    for (const slug of [
      'images',
      'videos',
      'responses',
      'video-status',
      'chat',
    ]) {
      const sections = handbook.find((p) => p.slug === slug)?.sections ?? []
      expect(
        JSON.parse(sections.find((s) => s.id === 'result')?.code ?? 'null'),
        slug
      ).toBeTruthy()
      expect(
        sections.find((s) => s.id === 'troubleshoot')?.table?.length,
        slug
      ).toBeGreaterThan(2)
    }
  })
  it('distinguishes optional protocols from available examples and links search to specific fields', () => {
    for (const slug of [
      'embeddings',
      'speech',
      'messages',
      'gemini',
      'video-remix',
    ]) {
      expect(handbook.find((p) => p.slug === slug)?.conditional, slug).toBe(
        true
      )
    }
    for (const [term, slug] of [
      ['dynamic_range', 'videos'],
      ['max_completion_tokens', 'chat'],
      ['prompt_extend_mode', 'images'],
    ]) {
      const page = searchHandbook(term)[0]
      expect(page.slug).toBe(slug)
      expect(matchURL(page, term)).toBe(`/guide/${slug}#fields-${term}`)
    }
    expect(matchURL(searchHandbook('videos 4K')[0], 'videos 4K')).toContain(
      '/guide/videos#'
    )
    const tools = searchHandbook('tool_calls')[0]
    expect(tools.slug).toBe('chat')
  })
  it('has unique field anchors and example responses that parse as JSON', () => {
    for (const page of handbook) {
      const ids = new Set(page.sections.map((s) => s.id))
      for (const section of page.sections) {
        if (section.language === 'JSON' && section.code) {
          expect(JSON.parse(section.code)).toBeTruthy()
        }
        for (const row of section.table?.slice(1) ?? []) {
          const anchor = parameterID(section, row[0])
          if (!anchor) continue
          expect(ids.has(anchor), `${page.slug}#${anchor}`).toBe(false)
          ids.add(anchor)
        }
      }
    }
  })
})

describe('public documentation', () => {
  it('documents the actual resolution tiers and durations for every connected media family', () => {
    for (const p of profiles) {
      const chapter = handbook.find(
        (c) => c.slug === (p.seconds ? 'videos' : 'images')
      )
      const table = chapter?.sections.find(
        (s) => s.id === 'output-formats'
      )?.table
      for (const model of p.models) {
        const row = table?.find((r) => r[0].split('、').includes(model))
        expect(row?.[1], model).toBe(p.levels.join('、'))
        if (p.seconds) expect(row?.[2], model).toBe(`${p.seconds.join('–')} 秒`)
      }
    }
  })
  it('exposes media options on the same endpoints as the examples', () => {
    for (const schema of [
      'CxyVideo',
      'ImageEditRequest',
      'ImageGenerationRequest',
    ] as const) {
      const props = spec.components.schemas[schema].properties
      expect(props).toHaveProperty('resolution')
      expect(props).toHaveProperty('ratio')
    }
  })
  it('keeps deep links and section anchors unique and resolvable', () => {
    const urls = handbook.map(documentURL)
    expect(new Set(urls).size).toBe(urls.length)
    for (const p of handbook) {
      expect(p.summary).toBeTruthy()
      expect(new Set(p.sections.map((s) => s.id)).size).toBe(p.sections.length)
      for (const s of p.sections) {
        if (s.table) {
          for (const row of s.table) expect(row.length).toBe(s.table[0].length)
        }
        for (const [, target] of s.links || []) {
          if (target.startsWith('/guide/')) {
            const [url, hash] = target.split('#')
            expect(urls).toContain(url)
            if (hash) {
              expect(
                handbook
                  .find((x) => documentURL(x) === url)
                  ?.sections.some((s) => s.id === hash),
                target
              ).toBe(true)
            }
          }
        }
      }
    }
  })
  it('finds endpoints, parameters and multi-word text', () => {
    expect(searchHandbook('/v1/embeddings')[0].slug).toBe('embeddings')
    expect(searchHandbook('max_completion_tokens')[0].slug).toBe('chat')
    expect(searchHandbook('POST audio/speech')[0].slug).toBe('speech')
    expect(searchHandbook('1234nonexistent')).toHaveLength(0)
  })
  it.each([
    ['images', 'yike', 'qwen-image-3.0', 'prompt'],
    ['image-edits', 'request', 'qwen-image-2.0', 'image'],
    ['videos', 'request', 'MiniMax-H3', 'seconds'],
    ['image-edits', 'yike', 'qwen-image-2.0-pro', 'image'],
    ['videos', 'yike', 'wan3.0-video', 'prompt'],
    ['videos', 'video-models', 'happywan', 'seconds'],
    ['responses', 'yike', 'qwen-image-3.0', 'input'],
  ])(
    'documents the %s request for %s with a gateway key',
    (slug, id, model, field) => {
      const chapter = handbook.find((item) => item.slug === slug)
      const example = chapter?.sections.find((s) => s.id === id)?.code ?? ''
      expect(example).toContain(`{{origin}}${chapter?.path}`)
      expect(example).toContain('$OPENAI_API_KEY')
      expect(example).not.toContain('AccessKey')
      const payload = JSON.parse(
        example.split("<<'JSON'\n")[1].split('\nJSON')[0]
      )
      expect(payload.model).toBe(model)
      expect(payload[field]).toBeTruthy()
      expect(searchHandbook(model)).toContain(chapter)
    }
  )
  it.each(['/v1/videos', '/v1/images/edits'] as const)(
    'describes the JSON transport and HTTPS references for %s',
    (path) => {
      const operation = spec.paths[path].post
      expect(operation.requestBody.content).toHaveProperty(['application/json'])
      expect(operation.requestBody.content).toHaveProperty([
        'multipart/form-data',
      ])
      const chapter = handbook.find((item) => item.path === path)
      expect(chapter?.sections.find((s) => s.id === 'auth')?.body).toContain(
        'application/json'
      )
      expect(JSON.stringify(chapter)).not.toContain('@input.png')
      const fields = chapter?.sections.find((s) => s.id === 'fields')?.table
      const field = path === '/v1/videos' ? 'input_reference' : 'image'
      expect(fields?.find(([key]) => key === field)?.[3]).toContain('HTTPS')
    }
  )
  it('matches the public OpenAPI contract and omits unimplemented handlers', () => {
    for (const path of [
      '/v1/videos/{task_id}/content',
      '/v1/tasks/{task_id}/artifacts/{artifact_key}/content',
    ]) {
      expect(spec.paths).toHaveProperty([path, 'head', 'responses', '200'])
      expect(
        handbook
          .find((p) => p.path === path)
          ?.sections.some((s) => s.id === 'head')
      ).toBe(true)
    }
    const pages = apiGroups.flatMap((g) => g.pages)
    const paths = Object.entries(spec.paths)
    expect(paths).toHaveLength(pages.length)
    for (const [path, ops] of paths) {
      expect(path).not.toMatch(
        /fine-tunes|\/v1\/files(?:$|\/\{)|variations|countTokens/
      )
      const p = pages.find((item) => item.path === path)
      expect(p?.method).toBe(Object.keys(ops)[0].toUpperCase())
      const code = p?.sections.find((s) => s.id === 'request')?.code ?? ''
      expect(code).toContain('$OPENAI_API_KEY')
      if (code.includes("<<'JSON'")) {
        expect(
          JSON.parse(code.split("<<'JSON'\n")[1].split('\nJSON')[0])
        ).toBeTruthy()
      }
    }
    for (const m of JSON.stringify(spec).matchAll(
      /#\/components\/schemas\/(\w+)/g
    )) {
      expect(spec.components.schemas).toHaveProperty(m[1])
    }
  })
})
