import { ChevronUp } from 'lucide-react'
import { type ComponentType, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import type { PricingData } from '@/features/pricing/types'
import { useStatus } from '@/hooks/use-status'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'
import { useAuthStore } from '@/stores/auth-store'

import { catalog, type CatalogEntry } from './catalog'
import { EdgeNetwork, Hero, Invitation, Products } from './home'
import { Market } from './market'
import { Navigation, SiteFooter, type Page } from './navigation'

export type Inventory = {
  entries: CatalogEntry[]
  endpointMap?: PricingData['supported_endpoint']
  requestInventory?: () => void
  loading: boolean
  blocked: boolean
  enabled: boolean
  error: boolean
  retry: () => void
}
export function Portal({
  page = 'home',
  reader: Reader,
  needsInventory = true,
}: {
  page?: Page
  reader?: ComponentType<Inventory>
  needsInventory?: boolean
}) {
  const { status, loading } = useStatus()
  const { t } = useTranslation()
  const authed = useAuthStore((s) => !!s.auth.user)
  const pricing = getModuleAccessFromStatus(status, 'pricing')
  const blocked = pricing.requireAuth && !authed
  const [requested, setRequested] = useState(false)
  const priced =
    (needsInventory || requested) &&
    !['home', 'about', 'servers', 'cdn', 'storage'].includes(page) &&
    !loading &&
    !!status &&
    pricing.enabled &&
    !blocked
  const result = usePricingData(priced)
  const entries = useMemo(
    () => catalog(priced ? result.models : []),
    [priced, result.models]
  )
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 550)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    const anchor = window.location.hash.slice(1)
    if (page === 'home' && anchor === 'quickstart') {
      window.location.replace('/guide/quickstart')
    }
    if (page !== 'guide' && ['models', 'network'].includes(anchor)) {
      requestAnimationFrame(() =>
        document.querySelector(`#${anchor}`)?.scrollIntoView()
      )
    }
    return () => window.removeEventListener('scroll', onScroll)
  }, [page])
  return (
    <div className={`cx-root cx-page-${page}`}>
      <Navigation page={page} pricing={pricing.enabled} />
      <main>
        {page === 'home' && (
          <>
            <Hero />
            <Products />
            <EdgeNetwork />
            <Invitation />
          </>
        )}
        {page === 'market' && (
          <Market
            pricingGroup={result.pricingGroup}
            enabled={pricing.enabled}
            entries={entries}
            blocked={blocked}
            loading={loading || result.isLoading}
            error={!!result.error}
            retry={() => void result.refetch()}
          />
        )}
        {Reader && (
          <Reader
            entries={entries}
            endpointMap={result.endpointMap}
            requestInventory={() => setRequested(true)}
            enabled={pricing.enabled}
            blocked={blocked}
            loading={loading || result.isLoading}
            error={!!result.error}
            retry={() => void result.refetch()}
          />
        )}
      </main>
      <SiteFooter />
      {scrolled && (
        <button
          type='button'
          className='cx-top'
          onClick={() => window.scrollTo({ top: 0 })}
          aria-label={t('Back to top')}
        >
          <ChevronUp size={21} />
        </button>
      )}
    </div>
  )
}

export function MarketPage() {
  return <Portal page='market' />
}
