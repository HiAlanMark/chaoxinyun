import { ArrowDown, ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'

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
