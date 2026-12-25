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

const LEGACY_FORMAT_ALIASES: Record<string, string> = {
  'seedance-2.0-lite': 'doubao-seedance-2.0-lite',
  'seedance-2-0': 'doubao-seedance-2.0',
  'tcs-seedance-2.0': 'doubao-seedance-2.0',
  'doubao-seedance-2-0-260128': 'doubao-seedance-2.0',
  'doubao-seedance-2-0-260128-betydance': 'doubao-seedance-2.0',
  'doubao-seedance-2-0-fast-260128': 'doubao-seedance-2.0-fast',
  'doubao-seedance-2-0-fast-260129-betydance': 'doubao-seedance-2.0-fast',
  'doubao-seedance-2-0-mini-260615': 'doubao-seedance-2.0-mini',
  'doubao-seedance-2-0-mini-260616-betydance': 'doubao-seedance-2.0-mini',
  'seedance-2-5': 'doubao-seedance-2.5',
  'tcs-seedance-2.5': 'doubao-seedance-2.5',
  'tcs-seedance-2-5-bety': 'doubao-seedance-2.5',
  'doubao-seedance-2-5-260628': 'doubao-seedance-2.5',
  'doubao-seedance-2-5-betydance': 'doubao-seedance-2.5',
  'doubao-seedance-2-5-flash-261115': 'doubao-seedance-2.5-flash',
  'doubao-seedance-2-5-flash-261115-betydance': 'doubao-seedance-2.5-flash',
}

export function mediaFormat(id?: string) {
  const key = id?.toLowerCase() ?? ''
  return formats.get(key) ?? formats.get(LEGACY_FORMAT_ALIASES[key] ?? '')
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
