import { useTranslation } from 'react-i18next'

import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import type { ChannelOffer } from '../types'

export function ChannelChoice({
  offers,
  value,
  onChange,
  disabled,
}: {
  offers: ChannelOffer[]
  value?: number
  onChange: (id: number) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <label className='flex flex-wrap items-center gap-2 text-sm font-medium'>
      {t('Upstream channel')}
      <NativeSelect
        className='max-w-full'
        required
        value={value ?? ''}
        disabled={disabled || !offers.length}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        <NativeSelectOption value='' disabled>
          {offers.length ? t('Choose a channel') : t('No available channels')}
        </NativeSelectOption>
        {offers.map((o) => (
          <NativeSelectOption key={o.channel_id} value={o.channel_id}>
            {o.label || t('Channel')} #{o.channel_id}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
}
