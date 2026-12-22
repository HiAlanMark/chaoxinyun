import {
  ArrowRight,
  BookOpen,
  Boxes,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { modelGuideURL, modelPricingURL } from '@/lib/site-pages'

/** Keep the complete route ID for copying. Only name known model families. */
function displayName(id: string) {
  const seedance =
    /^doubao-seedance-(\d+)-(\d+)(-flash|-pro|-fast)?(?:-\d{6}(?:-[a-z]+)?)?$/i.exec(
      id
    )
  if (seedance) {
    const edition = seedance[3]?.slice(1).toLowerCase()
    const suffix = edition
      ? ` ${edition.charAt(0).toUpperCase()}${edition.slice(1)}`
      : ''
    return `Seedance ${seedance[1]}.${seedance[2]}${suffix}`
  }
  return id
}
export function FeaturedModels({
  models: listings,
}: {
  models: readonly string[]
}) {
  const { t } = useTranslation()
  const models = useMemo(() => [...new Set(listings)].slice(0, 5), [listings])
  const [selection, setSelection] = useState<string>()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = hovered || focused
  useEffect(() => {
    if (models.length < 2 || paused) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      setSelection((current) => {
        const position = Math.max(0, models.indexOf(current ?? ''))
        return models[(position + 1) % models.length]
      })
    }, 3000)
    return () => window.clearInterval(timer)
  }, [models, paused])
  const index = Math.max(0, models.indexOf(selection ?? ''))
  const id = models[index]
  const title = id ? displayName(id) : t('Connect your first model')
  const provider = id ? resolveModelProvider(id) : null
  function step(offset: number) {
    setSelection(models[(index + offset + models.length) % models.length])
  }
  return (
    <section
      className='cxc-panel cxc-recommended'
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={(e) => setFocused(e.target.matches(':focus-visible'))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
    >
      <div className='cxc-line'>
        <h2 className='cxc-title'>
          {id ? t('Recommended for you') : t('Integration guide')}
        </h2>
        {models.length > 1 && (
          <div className='cxc-model-step'>
            <Button
              size='icon-sm'
              variant='ghost'
              aria-label={t('Previous model')}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            <span>
              {index + 1} / {models.length}
            </span>
            <Button
              size='icon-sm'
              variant='ghost'
              aria-label={t('Next model')}
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      <div className='cxc-home-banner'>
        <div className='cxc-model-copy'>
          <div aria-live={paused ? 'polite' : 'off'} aria-atomic='true'>
            {id && (
              <p className='cxc-model-ready'>
                {t('Available in your billing group')}
              </p>
            )}
            <h3>{title}</h3>
            {id && title !== id && <code dir='ltr'>{id}</code>}
            {!id && (
              <p>
                {t(
                  'Find your endpoint, create a key and run an example request.'
                )}
              </p>
            )}
          </div>
          <div className='cxc-model-links'>
            <a
              className='cxc-primary'
              href={id ? modelPricingURL(id) : '/guide/quickstart'}
            >
              {id ? t('View model') : t('View guide')}
              <ArrowRight size={15} />
            </a>
            {id && (
              <>
                <a href={modelGuideURL(id)}>
                  <BookOpen size={16} />
                  {t('Model documentation')}
                </a>
                <CopyButton
                  value={id}
                  tooltip={t('Copy model ID')}
                  className='cxc-model-copy-id'
                />
              </>
            )}
          </div>
        </div>
        <div className='cxc-model-orbit' aria-hidden='true'>
          <div className='cxc-model-symbol'>
            {provider?.icon ? (
              getLobeIcon(provider.icon, 48)
            ) : (
              <Boxes size={42} strokeWidth={1.55} />
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
