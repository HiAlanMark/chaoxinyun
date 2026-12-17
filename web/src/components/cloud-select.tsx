import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

type Choice = { value: string; label: string; disabled?: boolean }

export function CloudSelect({
  id,
  description,
  label,
  value,
  options,
  onChange,
  disabled,
  className,
  prefix,
  placeholder,
}: {
  id?: string
  description?: string
  label: string
  value: string
  options: Choice[]
  onChange: (value: string) => void
  disabled?: boolean
  className?: string
  prefix?: string
  placeholder?: string
}) {
  return (
    <Select
      items={options}
      value={options.some((item) => item.value === value) ? value : null}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next)
      }}
    >
      <SelectTrigger
        id={id}
        title={label}
        aria-label={label}
        aria-describedby={description}
        className={cn('cx-select-control', className)}
      >
        {prefix && <span className='cx-select-prefix'>{prefix}</span>}
        <SelectValue
          placeholder={
            options.find((option) => option.value === value)?.label ??
            placeholder ??
            label
          }
        />
      </SelectTrigger>
      <SelectContent
        className='cx-select-panel'
        align='start'
        sideOffset={6}
        alignItemWithTrigger={false}
      >
        {options.map((option) => (
          <SelectItem
            disabled={option.disabled}
            key={option.value}
            value={option.value}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
