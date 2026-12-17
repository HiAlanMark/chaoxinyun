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
import { CalendarDays, Clock3, X } from 'lucide-react'
import { useState, useRef, useEffect } from 'react'
import { enUS, fr, ja, ru, vi, zhCN, zhTW } from 'react-day-picker/locale'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import dayjs from '@/lib/dayjs'
import { cn } from '@/lib/utils'

const calendarLocales = {
  en: enUS,
  zhCN,
  zh: zhCN,
  'zh-CN': zhCN,
  zhTW,
  'zh-TW': zhTW,
  fr,
  ru,
  ja,
  vi,
} as const

export function DateCalendar({
  value,
  onChange,
}: {
  value?: Date
  onChange: (date: Date) => void
}) {
  const { i18n } = useTranslation()
  const locale =
    calendarLocales[i18n.language as keyof typeof calendarLocales] ?? enUS
  const year = new Date().getFullYear()
  return (
    <Calendar
      mode='single'
      captionLayout='dropdown'
      locale={locale}
      selected={value}
      defaultMonth={value}
      startMonth={new Date(year - 100, 0)}
      endMonth={new Date(year + 100, 11)}
      onSelect={(_, day) => {
        const next = new Date(day)
        next.setHours(
          value?.getHours() ?? 0,
          value?.getMinutes() ?? 0,
          value?.getSeconds() ?? 0,
          0
        )
        onChange(next)
      }}
    />
  )
}

function TimeColumn({
  label,
  size,
  value,
  onChange,
}: {
  label: string
  size: number
  value: number
  onChange: (n: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const parent = ref.current
    const selected = parent?.children[value] as HTMLElement | undefined
    if (!parent || !selected) return
    parent.scrollTop =
      selected.offsetTop - (parent.clientHeight - selected.clientHeight) / 2
  }, [value])
  return (
    <div className='cx-time-unit'>
      <span>{label}</span>
      <div
        role='group'
        aria-label={label}
        ref={ref}
        onKeyDown={(e) => {
          const active = ref.current
          if (!active) return
          const next = (
            {
              ArrowDown: (value + 1) % size,
              ArrowUp: (value + size - 1) % size,
              Home: 0,
              End: size - 1,
            } as Record<string, number>
          )[e.key]
          if (next === undefined) return
          e.preventDefault()
          e.stopPropagation()
          onChange(next)
          ;(active.children[next] as HTMLButtonElement)?.focus({
            preventScroll: true,
          })
        }}
      >
        {Array.from({ length: size }, (_, i) => (
          <button
            type='button'
            key={i}
            tabIndex={value === i ? 0 : -1}
            aria-pressed={value === i}
            onClick={() => onChange(i)}
          >
            {String(i).padStart(2, '0')}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ClockColumns({
  value,
  onChange,
}: {
  value: Date
  onChange: (date: Date) => void
}) {
  const { t } = useTranslation()
  const parts = [value.getHours(), value.getMinutes(), value.getSeconds()]
  return (
    <div className='cx-time-columns'>
      {[t('Hours'), t('Minutes'), t('Seconds')].map((label, i) => (
        <TimeColumn
          key={label}
          label={label}
          value={parts[i]}
          size={i === 0 ? 24 : 60}
          onChange={(n) => {
            const next = new Date(value)
            const copy = [...parts]
            copy[i] = n
            next.setHours(copy[0], copy[1], copy[2], 0)
            onChange(next)
          }}
        />
      ))}
    </div>
  )
}

interface DateTimePickerProps {
  value?: Date
  onChange?: (date: Date | undefined) => void
  placeholder?: string
  className?: string
}

export function DateTimePicker({
  value,
  onChange,
  placeholder,
  className,
}: DateTimePickerProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [clock, setClock] = useState(false)
  const [time, setTime] = useState<string>()
  const [date, setDate] = useState(value)
  const stamp = value?.getTime()
  useEffect(() => {
    setDate(stamp === undefined ? undefined : new Date(stamp))
  }, [stamp])
  function update(next?: Date) {
    setDate(next)
    setTime(undefined)
    onChange?.(next)
  }
  function typeTime(text: string) {
    if (!date || !text) {
      setTime(undefined)
      return
    }
    setTime(text)
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(text)) return
    const [h, m, s = 0] = text.split(':').map(Number)
    const next = new Date(date)
    next.setHours(h, m, s, 0)
    setDate(next)
    onChange?.(next)
  }
  return (
    <div className={cn('cx-datetime', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button type='button' variant='outline' className='cx-date-entry' />
          }
        >
          <CalendarDays size={16} />
          <span>
            {date
              ? dayjs(date).format('YYYY-MM-DD')
              : (placeholder ?? t('Select date'))}
          </span>
        </PopoverTrigger>
        <PopoverContent align='start' className='cx-calendar-pop'>
          <DateCalendar
            value={date}
            onChange={(next) => {
              update(next)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      <div className='cx-time-field'>
        <Input
          type='text'
          disabled={!date}
          aria-label={t('Time')}
          autoComplete='off'
          maxLength={8}
          value={time ?? (date ? dayjs(date).format('HH:mm:ss') : '00:00:00')}
          onChange={(e) => typeTime(e.target.value)}
          onBlur={() => setTime(undefined)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && date) {
              e.preventDefault()
              setClock(true)
            }
          }}
          onClick={() => {
            if (date) setClock(true)
          }}
        />
        <Popover open={clock && !!date} onOpenChange={setClock}>
          <PopoverTrigger
            render={
              <Button
                type='button'
                variant='ghost'
                size='icon'
                disabled={!date}
                aria-label={t('Select time')}
              />
            }
          >
            <Clock3 size={15} />
          </PopoverTrigger>
          <PopoverContent align='end' className='cx-clock-pop'>
            {date && <ClockColumns value={date} onChange={update} />}
            <div className='cx-time-actions'>
              <Button
                variant='ghost'
                type='button'
                size='sm'
                onClick={() => {
                  if (date) {
                    const now = new Date()
                    const next = new Date(date)
                    next.setHours(
                      now.getHours(),
                      now.getMinutes(),
                      now.getSeconds(),
                      0
                    )
                    update(next)
                  }
                }}
              >
                {t('Current time')}
              </Button>
              <Button type='button' size='sm' onClick={() => setClock(false)}>
                {t('Done')}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
      {date && (
        <Button
          type='button'
          variant='ghost'
          size='icon'
          onClick={() => update()}
          className='cx-date-clear'
          aria-label={t('Clear')}
        >
          <X size={15} />
        </Button>
      )}
    </div>
  )
}
