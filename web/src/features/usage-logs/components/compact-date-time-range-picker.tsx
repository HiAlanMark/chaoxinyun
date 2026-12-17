/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { CalendarDays, Clock3 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ClockColumns, DateCalendar } from '@/components/datetime-picker'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useMediaQuery } from '@/hooks/use-media-query'
import dayjs from '@/lib/dayjs'
import { cn } from '@/lib/utils'

interface CompactDateTimeRangePickerProps {
  start?: Date
  end?: Date
  onChange: (range: { start?: Date; end?: Date }) => void
  className?: string
}

function toInputValue(date?: Date): string {
  return date ? dayjs(date).format('YYYY-MM-DD HH:mm:ss') : ''
}

function fromInputValue(value: string): Date | undefined {
  if (!value) return undefined
  const normalized = value.replace('T', ' ')
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(normalized)) return undefined
  const exact = normalized.length === 16 ? `${normalized}:00` : normalized
  const date = new Date(exact.replace(' ', 'T'))
  if (!Number.isFinite(date.getTime()) || toInputValue(date) !== exact) {
    return undefined
  }
  return date
}

export function CompactDateTimeRangePicker({
  start,
  end,
  onChange,
  className,
}: CompactDateTimeRangePickerProps) {
  const { t } = useTranslation()
  const compact = useMediaQuery('(max-width:555px), (max-height:520px)')
  const [active, setActive] = useState<'start' | 'end'>('start')
  const [open, setOpen] = useState(false)
  const [draftStart, setDraftStart] = useState(toInputValue(start))
  const [draftEnd, setDraftEnd] = useState(toInputValue(end))

  const label = useMemo(() => {
    if (!start && !end) return t('Date Range')
    const startText = start ? dayjs(start).format('YYYY-MM-DD HH:mm:ss') : '-'
    const endText = end ? dayjs(end).format('YYYY-MM-DD HH:mm:ss') : '-'
    return `${startText} ~ ${endText}`
  }, [end, start, t])

  const mobileLabel = useMemo(() => {
    if (!start || !end) return label
    if (dayjs(start).isSame(end, 'day')) {
      return `${dayjs(start).format('MM/DD HH:mm:ss')}–${dayjs(end).format('HH:mm:ss')}`
    }
    return label
  }, [start, end, label])

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setActive('start')
      setDraftStart(toInputValue(start))
      setDraftEnd(toInputValue(end))
    }
    setOpen(nextOpen)
  }

  const a = fromInputValue(draftStart)
  const b = fromInputValue(draftEnd)
  let problem = ''
  if ((draftStart && !a) || (draftEnd && !b)) {
    problem = t('Enter a valid date and time.')
  } else if (a && b && a > b) {
    problem = t('End time cannot be earlier than start time.')
  }
  const selected = active === 'start' ? a : b
  const fallback =
    active === 'start'
      ? dayjs(b ?? new Date())
          .startOf('day')
          .toDate()
      : dayjs(a ?? new Date())
          .endOf('day')
          .toDate()
  const choose = (date: Date) =>
    (active === 'start' ? setDraftStart : setDraftEnd)(toInputValue(date))
  const applyDraft = () => {
    if (problem) return
    onChange({
      start: fromInputValue(draftStart),
      end: fromInputValue(draftEnd),
    })
    setOpen(false)
  }

  const applyPreset = (kind: 'today' | '7d' | 'week' | '30d' | 'month') => {
    const now = dayjs()
    const presets = {
      today: {
        start: now.startOf('day').toDate(),
        end: now.endOf('day').toDate(),
      },
      '7d': {
        start: now.subtract(6, 'day').startOf('day').toDate(),
        end: now.endOf('day').toDate(),
      },
      week: {
        start: now.startOf('week').toDate(),
        end: now.endOf('week').toDate(),
      },
      '30d': {
        start: now.subtract(29, 'day').startOf('day').toDate(),
        end: now.endOf('day').toDate(),
      },
      month: {
        start: now.startOf('month').toDate(),
        end: now.endOf('month').toDate(),
      },
    }
    const range = presets[kind]
    setDraftStart(toInputValue(range.start))
    setDraftEnd(toInputValue(range.end))
    onChange(range)
    setOpen(false)
  }

  const trigger = (
    <Button
      type='button'
      variant='outline'
      aria-label={label}
      className={cn(
        'w-full justify-start gap-2 px-2.5 text-sm leading-5 font-normal tabular-nums',
        !start && !end && 'text-muted-foreground',
        className
      )}
    >
      <CalendarDays className='text-muted-foreground size-4 shrink-0' />
      <span className='hidden truncate sm:block'>{label}</span>
      <span className='min-w-0 [overflow-wrap:anywhere] whitespace-normal sm:hidden'>
        {mobileLabel}
      </span>
    </Button>
  )
  const controls = (
    <>
      <div className='cx-range-presets'>
        {(
          [
            ['today', t('Today')],
            ['7d', t('7 Days')],
            ['week', t('This week')],
            ['30d', t('30 Days')],
            ['month', t('Current month')],
          ] as const
        ).map(([key, title]) => (
          <Button
            key={key}
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => applyPreset(key)}
          >
            {title}
          </Button>
        ))}
      </div>
      <div className='cx-range-fields'>
        {(['start', 'end'] as const).map((key) => {
          const first = key === 'start'
          const name = first ? t('Start Time') : t('End Time')
          const value = first ? draftStart : draftEnd
          return (
            <label key={key} data-focus={key === active}>
              <span>
                <Clock3 size={14} />
                {name}
              </span>
              <Input
                type='text'
                aria-label={name}
                autoComplete='off'
                maxLength={19}
                value={value}
                placeholder='YYYY-MM-DD HH:mm:ss'
                aria-invalid={!!value && !fromInputValue(value)}
                onFocus={() => setActive(key)}
                onClick={() => setActive(key)}
                onChange={(e) => {
                  setActive(key)
                  ;(first ? setDraftStart : setDraftEnd)(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    applyDraft()
                  }
                }}
              />
            </label>
          )
        })}
      </div>
      <div className='cx-range-pickers'>
        <DateCalendar
          key={active + dayjs(selected ?? fallback).format('YYYY-MM')}
          value={selected ?? fallback}
          onChange={choose}
        />
        <ClockColumns value={selected ?? fallback} onChange={choose} />
      </div>
      {problem && (
        <p className='cx-range-error' role='alert'>
          {problem}
        </p>
      )}
    </>
  )
  const actions = (
    <div className='cx-time-actions'>
      <Button
        type='button'
        size='sm'
        variant='ghost'
        onClick={() => {
          setDraftStart('')
          setDraftEnd('')
          setActive('start')
        }}
      >
        {t('Clear')}
      </Button>
      <Button
        type='button'
        variant='outline'
        size='sm'
        onClick={() => setOpen(false)}
      >
        {t('Cancel')}
      </Button>
      <Button type='button' size='sm' disabled={!!problem} onClick={applyDraft}>
        {t('Confirm')}
      </Button>
    </div>
  )
  if (compact) {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger render={trigger} />
        <DialogContent className='cx-range-sheet' showCloseButton={false}>
          <DialogTitle className='sr-only'>{t('Date Range')}</DialogTitle>
          <div className='cx-range-scroll'>{controls}</div>
          {actions}
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align='start'
        className='cx-range-pop'
        aria-label={t('Date Range')}
      >
        {controls}
        {actions}
      </PopoverContent>
    </Popover>
  )
}
