import { DEFAULT_LOGO, DEFAULT_SYSTEM_NAME } from '@/lib/constants'

// Keep in sync with publicSite.HasWordmark in router/chaoxinyun.go.
export const CXY_NAME = '超信云'
export const CXY_MARK = '/cxy/mark.svg'
// The stored logo URL predates this artwork and may be cached for a week.
export const CXY_COMPACT_MARK = `${CXY_MARK}?v=2`
export const CXY_WORDMARK = '/cxy/brand.svg'
export const CXY_ICON = '/cxy/site-icon.svg'

export function isSiteLogo(logo?: string) {
  return (
    !logo ||
    logo === CXY_MARK ||
    logo === CXY_COMPACT_MARK ||
    logo === CXY_WORDMARK ||
    logo === DEFAULT_LOGO ||
    logo === '/cxy/logo.png'
  )
}

// Avoid flashing the unconfigured placeholder while the first status request runs.
export function siteName(name: string, logo: string, loading: boolean) {
  if (loading && name === DEFAULT_SYSTEM_NAME && logo === DEFAULT_LOGO) {
    return CXY_NAME
  }
  return name || CXY_NAME
}

export function hasWordmark(name: string, logo?: string) {
  return name === CXY_NAME && isSiteLogo(logo)
}
