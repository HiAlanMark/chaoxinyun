import chapters from '../../../../router/cxy_docs.json'

export type Section = {
  id: string
  title: string
  body?: string
  code?: string
  language?: string
  table?: string[][]
  links?: string[][]
  kind?: string
}
export type Chapter = {
  slug: string
  title: string
  group: string
  summary: string
  method?: string
  path?: string
  conditional?: boolean
  sections: Section[]
}
export const handbook: Chapter[] = chapters
export const documentURL = (page: Chapter) =>
  page.slug ? `/guide/${page.slug}` : '/guide'
export const grouped = [...new Set(handbook.map((p) => p.group))].map(
  (group) => ({ group, pages: handbook.filter((p) => p.group === group) })
)
export const apiGroups = grouped.filter((g) => g.pages[0].method)
// Keep anchors stable in both the initial HTML and the browser reader.
export function parameterID(section: Section, name: string) {
  const column = section.table?.[0]?.[0]
  if (!column || !['参数', '字段', '请求头', '响应头'].includes(column)) return
  if (!/^[a-zA-Z][\w.[\]-]*$/.test(name)) return
  return `${section.id}-${name.replaceAll('[]', '').replaceAll('.', '-')}`
}
const normalized = (s: string) => s.toLowerCase().replaceAll(/\s+/g, ' ')
const searchWords = (query: string) =>
  normalized(query.trim()).split(' ').filter(Boolean)
const index = handbook.map((p) => ({
  page: p,
  label: normalized([p.title, p.path, p.slug, p.method, p.group].join(' ')),
  parameters: new Set(
    p.sections.flatMap(
      (section) =>
        section.table
          ?.slice(1)
          .flatMap(([key]) =>
            parameterID(section, key) ? [normalized(key)] : []
          ) ?? []
    )
  ),
  detail: normalized(
    [
      p.summary,
      ...p.sections.map((s) =>
        [s.title, s.body, s.code, ...(s.table || []).flat()].join(' ')
      ),
    ].join(' ')
  ),
}))
export function searchHandbook(query: string) {
  const words = searchWords(query)
  if (!words.length) return handbook
  return index
    .map(({ page, label, parameters, detail }) => {
      const score = words.map((w) => {
        if (page.path?.toLowerCase() === w || page.slug === w) return 10
        if (parameters.has(w)) return 7
        if (label.includes(w)) return 4
        return detail.includes(w) ? 1 : 0
      })
      return {
        page,
        score: score.includes(0) ? 0 : score.reduce<number>((a, b) => a + b, 0),
      }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.page)
}

/** Prefer an exact parameter match, then the section with the most search terms. */
export function matchURL(page: Chapter, query: string) {
  const url = documentURL(page)
  const label = normalized(
    [page.title, page.path, page.slug, page.method].join(' ')
  )
  const words = searchWords(query).filter((word) => !label.includes(word))
  if (!words.length) return url
  let best = 0
  let anchor = ''
  for (const section of page.sections) {
    for (const [key] of section.table?.slice(1) ?? []) {
      if (!words.includes(normalized(key))) continue
      const id = parameterID(section, key)
      if (id) return `${url}#${id}`
    }
    const title = normalized(section.title)
    const detail = normalized(
      [section.body, section.code, ...(section.table ?? []).flat()].join(' ')
    )
    let score = 0
    for (const word of words) {
      if (title.includes(word)) score += 3
      else if (detail.includes(word)) score++
    }
    if (score > best) {
      best = score
      anchor = `#${section.id}`
    }
  }
  return url + anchor
}
