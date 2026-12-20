import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'

import { mediaFormat, mediaParameters } from './formats'

import './media-formats.css'

export function MediaLevels({
  id,
  showDuration = false,
}: {
  id?: string
  showDuration?: boolean
}) {
  const spec = mediaFormat(id)
  const { t } = useTranslation()
  if (!spec) return null
  return (
    <div
      className='cx-media-levels'
      role='group'
      aria-label={t('Output resolution')}
    >
      {spec.levels.map((level) => (
        <span key={level}>{level}</span>
      ))}
      {showDuration && spec.seconds && (
        <small>{spec.seconds.join('–')} s</small>
      )}
    </div>
  )
}

export function ResolutionPicker({
  id,
  resolution,
  onSelect,
}: {
  id: string
  resolution?: string
  onSelect: (level: string) => void
}) {
  const { t } = useTranslation()
  const spec = mediaFormat(id)
  if (!spec) return null
  return (
    <div
      className='cx-spec-select'
      role='group'
      aria-label={t('Output resolution')}
    >
      {spec.levels.map((level) => (
        <Button
          variant='ghost'
          size='sm'
          key={level}
          type='button'
          aria-pressed={level === (resolution ?? spec.defaultResolution)}
          onClick={() => onSelect(level)}
        >
          {level}
        </Button>
      ))}
    </div>
  )
}
export function MediaSpecs({
  id,
  resolution,
  onSelect,
}: {
  id: string
  resolution?: string
  onSelect: (level: string) => void
}) {
  const { t } = useTranslation()
  const spec = mediaFormat(id)
  const params = mediaParameters(id, resolution)
  if (!spec || !params) return null
  const { seconds, maxOutputs, ratios } = spec
  const prime4k =
    id.toLowerCase() === 'happywan-prime' && params.resolution === '4K'
  const choices = prime4k ? ['MP4'] : spec.formats
  return (
    <section
      className='cx-price-table cx-media-spec'
      aria-label={t('Output specifications')}
    >
      <div className='cx-spec-head'>
        <h2>{t('Output specifications')}</h2>
        <ResolutionPicker
          id={id}
          resolution={String(params.resolution)}
          onSelect={onSelect}
        />
      </div>
      <dl className='cx-spec-grid'>
        <div>
          <dt>{t('File format')}</dt>
          <dd>{choices.join(' / ')}</dd>
        </div>
        <div>
          <dt>{seconds ? t('Video duration') : t('Image count')}</dt>
          <dd>{seconds ? `${seconds.join('–')} s` : `1–${maxOutputs}`}</dd>
        </div>
        <div>
          <dt>{t('Aspect ratios')}</dt>
          <dd>
            {ratios.map((r) => (
              <span key={r}>{r}</span>
            ))}
          </dd>
        </div>
      </dl>
      <div className='cx-spec-code'>
        <code aria-live='polite'>
          {[
            params.resolution,
            params.ratio,
            params.seconds && `${String(params.seconds)} s`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </code>
        <CopyButton
          value={JSON.stringify(params, null, 2)}
          aria-label={t('Copy parameters')}
          size='sm'
        >
          {t('Copy parameters')}
        </CopyButton>
      </div>
      {prime4k && (
        <p>
          {t(
            'For 4K HDR, add the dynamic_range field with the value hdr. Only MP4 is available in 4K.'
          )}
        </p>
      )}
      {id.toLowerCase() === 'minimax-h3-fast' && (
        <p>{t('A 15-second request is billed as 14 seconds.')}</p>
      )}
      <p>
        {t(
          'The selected resolution is used in the API example. Pixel dimensions vary by model and aspect ratio.'
        )}
      </p>
    </section>
  )
}
