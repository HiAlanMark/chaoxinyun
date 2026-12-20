import { render, screen } from '@testing-library/react'
import { useForm } from 'react-hook-form'
import { expect, test, vi } from 'vitest'

import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupInput } from '@/components/ui/input-group'
import { SidebarProvider } from '@/components/ui/sidebar'

import { ConsoleFrame } from '../frame'

vi.mock('../console-header', () => ({
  ConsoleHeader: () => null,
  SidebarToggle: () => null,
}))
vi.mock('../navigation', () => ({
  useConsoleNav: () => ({ groups: [], all: [] }),
  home: '/keys',
}))
vi.mock('@/hooks/use-status', () => ({ useStatus: () => ({ status: {} }) }))
vi.mock('@/hooks/use-sidebar-view', () => ({
  useSidebarView: () => ({ navGroups: [] }),
}))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useLocation: () => '/keys',
}))

function Editor() {
  const form = useForm({ defaultValues: { name: '' } })
  return (
    <Form {...form}>
      <FormField
        control={form.control}
        name='name'
        render={({ field }) => (
          <FormItem>
            <FormLabel>Name</FormLabel>
            <FormControl>
              <Input {...field} />
            </FormControl>
          </FormItem>
        )}
      />
      <InputGroup>
        <InputGroupInput aria-label='Search' />
      </InputGroup>
      <Button variant='outline'>Cancel</Button>
      <Button>Save</Button>
    </Form>
  )
}

test('the console includes portalled controls and restores public styles on exit', () => {
  const { unmount } = render(
    <SidebarProvider>
      <ConsoleFrame>
        <Editor />
      </ConsoleFrame>
    </SidebarProvider>
  )
  expect(document.documentElement).toHaveAttribute('data-cxy-console')
  unmount()
  expect(document.documentElement).not.toHaveAttribute('data-cxy-console')
})

test('fields and actions retain their visual roles through form composition', () => {
  render(<Editor />)
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
    'data-cxy-field',
    'input'
  )
  expect(
    screen.getByRole('textbox', { name: 'Search' }).parentElement
  ).toHaveAttribute('data-cxy-field', 'group')
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute(
    'data-variant',
    'outline'
  )
  expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute(
    'data-variant',
    'default'
  )
})
