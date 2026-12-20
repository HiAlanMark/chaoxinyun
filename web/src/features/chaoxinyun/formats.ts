import profiles from '../../../../router/cxy_formats.json'

type Profile = (typeof profiles)[number]

const formats = new Map<string, Profile>()
for (const profile of profiles) {
  for (const name of profile.models) formats.set(name.toLowerCase(), profile)
}

export const levels = [
  '480P',
  '720P',
  '768P',
  '1080P',
  '1K',
  '2K',
  '4K',
] as const

export function mediaFormat(id?: string) {
  return formats.get(id?.toLowerCase() ?? '')
}

export function mediaParameters(id: string, resolution?: string) {
  const spec = mediaFormat(id)
  if (!spec) return
  const level =
    resolution && spec.levels.includes(resolution)
      ? resolution
      : spec.defaultResolution
  const fields: Record<string, string | number> = {
    resolution: level,
    ratio: '16:9',
  }
  if (spec.seconds) fields.seconds = 5
  return fields
}
