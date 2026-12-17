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
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { CxyWordmark } from '@/components/cxy-wordmark'
import { Skeleton } from '@/components/ui/skeleton'
import { useSystemConfig } from '@/hooks/use-system-config'
import { hasWordmark, siteName } from '@/lib/cxy-brand'

type AuthLayoutProps = {
  children: React.ReactNode
}

export function AuthLayout({ children }: AuthLayoutProps) {
  const { t } = useTranslation()
  const { systemName, logo, loading } = useSystemConfig()
  const useWordmark = hasWordmark(siteName(systemName, logo, loading), logo)

  return (
    <div className='cx-auth relative grid min-h-svh max-w-none'>
      <Link
        to='/'
        className='absolute top-4 left-4 z-10 flex items-center gap-2 transition-opacity hover:opacity-80 sm:top-8 sm:left-8'
      >
        {useWordmark && (
          <h1>
            <CxyWordmark className='w-[120px] sm:w-[144px]' />
          </h1>
        )}
        {!useWordmark && loading && <Skeleton className='h-8 w-32' />}
        {!useWordmark && !loading && (
          <>
            <img
              src={logo}
              alt={t('Logo')}
              className='h-8 w-8 object-contain'
            />
            <h1 className='text-xl font-medium'>{systemName}</h1>
          </>
        )}
      </Link>
      <div className='container flex items-center pt-16 sm:pt-0'>
        <div className='cx-auth-card mx-auto flex w-full flex-col justify-center space-y-2 px-4 py-8 sm:w-[480px] sm:p-8'>
          {children}
        </div>
      </div>
    </div>
  )
}
