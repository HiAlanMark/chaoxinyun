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
import { getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'

import { Button } from '@/components/ui/button'

import { DataTableCardGrid } from '../../layout/card-grid'
import { MobileCardList } from '../../layout/mobile-card-list'
import { StaticDataTable } from '../../static/static-data-table'
import { DataTableView } from '../data-table-view'

const columns = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'usage', header: 'Usage' },
]
const rows = [{ name: 'Test model', usage: 10 }]
const empty: typeof rows = []

it('keeps a compact, readable placeholder for unfiltered static tables in dialogs', () => {
  render(
    <StaticDataTable
      data={empty}
      columns={[
        { id: 'name', header: 'Name' },
        { id: 'usage', header: 'Usage' },
      ]}
    />
  )
  expect(screen.getByRole('cell', { name: 'No Data' })).toHaveAttribute(
    'colspan',
    '2'
  )
  expect(screen.queryByText(/adjusting your filters/i)).not.toBeInTheDocument()
})

function Fixture(props: {
  empty?: boolean
  loading?: boolean
  view?: 'grid' | 'mobile'
}) {
  const table = useReactTable({
    columns,
    data: props.empty ? empty : rows,
    getCoreRowModel: getCoreRowModel(),
    initialState: { sorting: [{ id: 'usage', desc: false }] },
  })
  const shared = {
    table,
    isLoading: props.loading,
    emptyTitle: 'No models',
    emptyAction: <a href='/market'>Browse models</a>,
  }

  if (props.view === 'mobile') return <MobileCardList {...shared} />
  if (props.view === 'grid') return <DataTableCardGrid {...shared} />

  return (
    <>
      <Button onClick={() => table.getColumn('usage')?.toggleVisibility()}>
        Toggle usage
      </Button>
      <DataTableView
        {...shared}
        splitHeader
        pinnedColumns={[{ columnId: 'name', side: 'left' }]}
      />
    </>
  )
}

it('keeps pinned label cells and the sort direction inside a keyboard-scrollable table', () => {
  render(<Fixture />)
  const table = screen.getByRole('table')
  const scrollArea = table.parentElement
  expect(scrollArea).toHaveClass('overflow-auto')
  expect(scrollArea).toHaveAttribute('tabindex', '0')
  expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveClass(
    'sticky',
    'left-0'
  )
  expect(screen.getByRole('cell', { name: 'Test model' })).toHaveClass(
    'sticky',
    'left-0'
  )
  expect(screen.getByRole('columnheader', { name: 'Usage' })).toHaveAttribute(
    'aria-sort',
    'ascending'
  )
})

it('aligns the empty state with visible columns when a user hides one', async () => {
  const user = userEvent.setup()
  render(<Fixture empty />)
  const message = screen.getByRole('cell')
  expect(message).toHaveAttribute('colspan', '2')
  await user.click(screen.getByRole('button', { name: 'Toggle usage' }))
  expect(screen.getAllByRole('columnheader')).toHaveLength(1)
  expect(message).toHaveAttribute('colspan', '1')
})

it('marks the table busy until rows replace its skeleton', () => {
  const { rerender } = render(<Fixture loading />)
  expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText('No models')).not.toBeInTheDocument()
  rerender(<Fixture />)
  expect(screen.getByRole('table')).not.toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('cell', { name: 'Test model' })).toBeVisible()
})

it.each(['mobile', 'grid'] as const)(
  'keeps the empty action available in %s view',
  (view) => {
    render(<Fixture empty view={view} />)
    expect(screen.getByText('No models')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Browse models' })).toHaveAttribute(
      'href',
      '/market'
    )
  }
)
