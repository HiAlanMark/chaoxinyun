import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import type { ChannelModelCapability } from '@/features/pricing/types'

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

function resolveAvailableLevels(
  specLevels: readonly string[],
  capability?: ChannelModelCapability
): string[] {
  if (!capability?.resolutions?.length) {
    return [...specLevels]
  }
  const allowed = new Set(
    capability.resolutions.map((item) => item.trim().toUpperCase())
  )
  const matched = specLevels.filter((level) =>
    allowed.has(level.trim().toUpperCase())
  )
  if (matched.length > 0) return matched
  return capability.resolutions.filter((item) => item.trim().length > 0)
}

export function ResolutionPicker({
  id,
  resolution,
  capability,
  onSelect,
}: {
  id: string
  resolution?: string
  capability?: ChannelModelCapability
  onSelect: (level: string) => void
}) {
  const { t } = useTranslation()
  const spec = mediaFormat(id)
  if (!spec) return null
  const availableLevels = resolveAvailableLevels(spec.levels, capability)
  let currentLevel = availableLevels[0] ?? spec.defaultResolution
  if (resolution && availableLevels.includes(resolution)) {
    currentLevel = resolution
  } else if (availableLevels.includes(spec.defaultResolution)) {
    currentLevel = spec.defaultResolution
  }
  return (
    <div
      className='cx-spec-select'
      role='group'
      aria-label={t('Output resolution')}
    >
      {availableLevels.map((level) => (
        <Button
          variant='ghost'
          size='sm'
          key={level}
          type='button'
          aria-pressed={level === currentLevel}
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
  capability,
  onSelect,
}: {
  id: string
  resolution?: string
  capability?: ChannelModelCapability
  onSelect: (level: string) => void
}) {
  const { t } = useTranslation()
  const spec = mediaFormat(id)
  if (!spec) return null
  const availableLevels = resolveAvailableLevels(spec.levels, capability)
  let effectiveResolution = availableLevels[0] ?? spec.defaultResolution
  if (resolution && availableLevels.includes(resolution)) {
    effectiveResolution = resolution
  } else if (availableLevels.includes(spec.defaultResolution)) {
    effectiveResolution = spec.defaultResolution
  }
  const params = mediaParameters(id, effectiveResolution)
  if (!params) return null
  if (!spec.levels.includes(effectiveResolution)) {
    params.resolution = effectiveResolution
  }
  const { seconds, maxOutputs, ratios } = spec
  const prime4k =
    id.toLowerCase() === 'happywan-prime' && params.resolution === '4K'
  let choices: readonly string[] = spec.formats
  if (prime4k) {
    choices = ['MP4']
  } else if (capability?.formats?.length) {
    choices = capability.formats.map((fmt) => fmt.toUpperCase())
  }
  let durationDisplay = `1–${maxOutputs}`
  if (capability?.duration) {
    durationDisplay = capability.duration
  } else if (seconds) {
    durationDisplay = `${seconds.join('–')} s`
  }
  const ratioChoices = capability?.ratios?.length ? capability.ratios : ratios
  if (ratioChoices.length > 0 && !ratioChoices.includes(String(params.ratio))) {
    params.ratio = ratioChoices[0]
  }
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
          capability={capability}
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
          <dd>{durationDisplay}</dd>
        </div>
        <div>
          <dt>{t('Aspect ratios')}</dt>
          <dd>
            {ratioChoices.map((r) => (
              <span key={r}>{r}</span>
            ))}
          </dd>
        </div>
      </dl>
      {capability?.note && (
        <p className='text-primary text-xs font-medium'>{capability.note}</p>
      )}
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
