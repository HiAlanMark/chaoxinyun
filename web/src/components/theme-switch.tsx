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

import { ChevronDown, Monitor, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTheme } from '@/context/theme-provider'

const icons = { system: Monitor, light: Sun, dark: Moon }
export function ThemeSwitch() {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()
  const Current = icons[theme]
  const options = {
    system: t('Follow system'),
    light: t('Light'),
    dark: t('Dark'),
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <Button
            type='button'
            variant='ghost'
            size='icon'
            className='cx-mode cx-header-tool'
            aria-label={t('Toggle theme')}
            title={options[theme]}
          />
        }
      >
        <Current size={18} />
        <span className='cx-tool-label'>
          {theme === 'system' ? t('Auto') : options[theme]}
        </span>
        <ChevronDown size={14} className='cx-tool-chevron' />
      </DropdownMenuTrigger>
      <DropdownMenuContent className='cx-mode-pop' align='end' sideOffset={8}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('Appearance mode')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            aria-label={t('Appearance mode')}
            value={theme}
            onValueChange={(value) => {
              if (value === 'system' || value === 'light' || value === 'dark') {
                setTheme(value)
              }
            }}
          >
            {(['system', 'light', 'dark'] as const).map((value) => {
              const Icon = icons[value]
              return (
                <DropdownMenuRadioItem key={value} value={value}>
                  <span
                    className='cx-mode-sample'
                    data-palette={value}
                    aria-hidden='true'
                  >
                    <i />
                    <i />
                    <i />
                  </span>
                  <Icon size={16} />
                  {options[value]}
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
