import { describe, expect, it } from 'vitest'

import profiles from '../../../../router/cxy_formats.json'
import spec from '../../../public/cxy/openapi.json'
import { apiGroups, documentURL, handbook, searchHandbook } from './handbook'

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
        if (p.seconds) expect(row?.[2], model).toBe(`${p.seconds.join('–')  } 秒`)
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
          if (target.startsWith('/guide/')) expect(urls).toContain(target)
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
    ['videos', 'request', 'minimax-h3', 'seconds'],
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
    const pages = apiGroups.flatMap((g) => g.pages)
    const paths = Object.entries(spec.paths)
    expect(paths).toHaveLength(pages.length)
    for (const [path, ops] of paths) {
      expect(path).not.toMatch(/fine-tunes|files|variations|countTokens/)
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
