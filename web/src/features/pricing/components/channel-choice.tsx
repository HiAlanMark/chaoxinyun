import { useTranslation } from 'react-i18next'

import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import type { ChannelOffer } from '../types'

export function ChannelChoice(props: {
  offers: ChannelOffer[]
  value?: number
  onChange: (id: number) => void
  disabled?: boolean
  allowAuto?: boolean
}) {
  const { t } = useTranslation()
  let placeholderText = t('No available channels')
  if (props.offers.length > 0) {
    placeholderText = props.allowAuto
      ? t('Automatic routing')
      : t('Choose a channel')
  }
  return (
    <label className='flex flex-wrap items-center gap-2 text-sm font-medium'>
      {t('Upstream channel')}
      <NativeSelect
        className='max-w-full'
        required={!props.allowAuto}
        value={props.value ?? ''}
        disabled={props.disabled || !props.offers.length}
        onChange={(event) =>
          props.onChange(
            event.target.value === '' ? 0 : Number(event.target.value)
          )
        }
      >
        <NativeSelectOption
          value=''
          disabled={!props.allowAuto || !props.offers.length}
        >
          {placeholderText}
        </NativeSelectOption>
        {props.offers.map((o) => (
          <NativeSelectOption key={o.channel_id} value={o.channel_id}>
            {o.label || t('Channel')} #{o.channel_id}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
}
