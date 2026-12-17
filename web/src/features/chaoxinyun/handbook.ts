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
  sections: Section[]
}
export const handbook: Chapter[] = chapters
export const documentURL = (page: Chapter) =>
  page.slug ? `/guide/${page.slug}` : '/guide'
export const grouped = [...new Set(handbook.map((p) => p.group))].map(
  (group) => ({ group, pages: handbook.filter((p) => p.group === group) })
)
export const apiGroups = grouped.filter((g) => g.pages[0].method)
const normalized = (s: string) => s.toLowerCase().replaceAll(/\s+/g, ' ')
const index = handbook.map((p) => ({
  page: p,
  label: normalized([p.title, p.path, p.slug, p.method, p.group].join(' ')),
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
  const words = normalized(query.trim()).split(' ').filter(Boolean)
  if (!words.length) return handbook
  return index
    .map(({ page, label, detail }) => {
      const score = words.map((w) => {
        if (label.includes(w)) return 3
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
