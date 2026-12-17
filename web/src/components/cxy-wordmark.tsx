import { CXY_NAME, CXY_WORDMARK } from '@/lib/cxy-brand'
import { cn } from '@/lib/utils'

// Both scripts are outlined in the artwork. Keep a single accessible name.
export function CxyWordmark({
  className,
  followTheme = true,
}: {
  className?: string
  followTheme?: boolean
}) {
  return (
    <span
      className={cn(
        'cx-wordmark block max-w-full',
        followTheme && 'cx-wordmark-auto',
        className
      )}
    >
      <img src={CXY_WORDMARK} alt={CXY_NAME} width='146' height='46' />
    </span>
  )
}
