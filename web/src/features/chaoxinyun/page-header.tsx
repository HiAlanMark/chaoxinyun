import { ArrowDown, ArrowRight } from 'lucide-react'
import { type ReactNode, useId } from 'react'

type PageLink = { href: string; label: string }
type PageHeaderProps = {
  title: string
  summary: string
  primary: PageLink
  secondary: PageLink
  art: ReactNode
}

/** Page-level structure and sizes are shared. A route only supplies copy, links and its illustration. */
export function PageHeader({
  title,
  summary,
  primary,
  secondary,
  art,
}: PageHeaderProps) {
  return (
    <header className='cx-page-header'>
      <div className='cx-container'>
        <div className='cx-page-intro'>
          <h1>{title}</h1>
          <p>{summary}</p>
          <div className='cx-page-actions'>
            <a href={primary.href}>
              {primary.label}
              {primary.href.startsWith('#') ? (
                <ArrowDown size={17} />
              ) : (
                <ArrowRight size={17} />
              )}
            </a>
            <a href={secondary.href}>
              {secondary.label}
              <ArrowRight size={17} />
            </a>
          </div>
        </div>
        <div className='cx-page-art' aria-hidden='true'>
          {art}
        </div>
      </div>
    </header>
  )
}

type CatalogPanelProps = {
  className: string
  title: string
  count?: number
  controls: ReactNode
  children: ReactNode
}

/** Shared layout for the main controls and data on public product pages. */
export function CatalogPanel({
  className,
  title,
  count,
  controls,
  children,
}: CatalogPanelProps) {
  const heading = useId()
  return (
    <section
      className={`cx-catalog-panel ${className}`}
      aria-labelledby={heading}
    >
      <div className='cx-catalog-bar'>
        <div className='cx-catalog-name'>
          <h2 id={heading}>{title}</h2>
          {count !== undefined && <span>{count}</span>}
        </div>
        {controls}
      </div>
      {children}
    </section>
  )
}
