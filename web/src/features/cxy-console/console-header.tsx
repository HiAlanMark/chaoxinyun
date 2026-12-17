import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar'
import { Navigation } from '@/features/chaoxinyun/navigation'
import { useStatus } from '@/hooks/use-status'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'

export function ConsoleHeader() {
  const { status } = useStatus()
  const { isMobile, toggleSidebar, openMobile } = useSidebar()
  return (
    <div className='cx-root cxc-site-head'>
      <Navigation
        page='console'
        pricing={getModuleAccessFromStatus(status, 'pricing').enabled}
        drawer={
          isMobile ? { open: openMobile, toggle: toggleSidebar } : undefined
        }
      />
    </div>
  )
}

export function SidebarToggle() {
  const { t } = useTranslation()
  const { open, isMobile, toggleSidebar } = useSidebar()
  if (isMobile) return null
  const Icon = open ? PanelLeftClose : PanelLeftOpen
  return (
    <Button
      type='button'
      variant='ghost'
      onClick={toggleSidebar}
      className='cxc-sidebar-toggle'
      aria-expanded={open}
      aria-label={t('Toggle sidebar')}
      title={t('Toggle sidebar')}
    >
      <Icon size={17} />
      {open && <span>{t('Collapse sidebar')}</span>}
    </Button>
  )
}
