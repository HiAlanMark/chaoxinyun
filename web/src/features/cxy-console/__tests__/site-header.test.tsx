import {
  createRootRoute,
  createRouter,
  createMemoryHistory,
  createRoute,
  RouterProvider,
  Outlet,
} from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

import { MainLinks, Navigation } from '@/features/chaoxinyun/navigation'

const state = vi.hoisted(() => ({ user: null as null | { id: number } }))
vi.mock('@/hooks/use-status', () => ({ useStatus: () => ({ status: {} }) }))
vi.mock('@/hooks/use-system-config', () => ({
  useSystemConfig: () => ({ systemName: '超信云', loading: false }),
}))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (select: (s: { auth: typeof state }) => unknown) =>
    select({ auth: state }),
}))
vi.mock('@/components/theme-switch', () => ({
  ThemeSwitch: () => <button type='button'>Theme</button>,
}))
vi.mock('../signed-tools', () => ({
  default: () => <button type='button'>Account menu</button>,
}))
beforeEach(() => {
  state.user = null
})

test.each([
  'home',
  'console',
  'market',
  'guide',
  'pricing',
  'about',
  'servers',
  'cdn',
] as const)(
  '%s has a single signed-in Console action that opens overview',
  async (page) => {
    state.user = { id: 1 }
    render(<Navigation page={page} pricing />)
    const header = within(screen.getByRole('banner'))
    expect(
      await header.findByRole('button', { name: 'Account menu' })
    ).toBeVisible()
    expect(header.getByRole('link', { name: 'Console' })).toHaveAttribute(
      'href',
      '/dashboard/overview'
    )
    const home = within(header.getByRole('navigation')).getByRole('link', {
      name: 'Home',
    })
    expect(home).toHaveAttribute('href', '/')
    expect(home.getAttribute('aria-current')).toBe(
      page === 'home' ? 'page' : null
    )
    expect(header.queryByRole('link', { name: 'API Keys' })).toBeNull()
    expect(header.getByRole('link', { name: 'Model library' })).toHaveAttribute(
      'href',
      '/market'
    )
    expect(header.getByRole('link', { name: 'Model pricing' })).toHaveAttribute(
      'href',
      '/pricing'
    )
    expect(header.getByRole('link', { name: 'About' })).toHaveAttribute(
      'href',
      '/about'
    )
    expect(header.queryByRole('button', { name: 'Cloud services' })).toBeNull()
    expect(header.queryByRole('button', { name: 'Developer tools' })).toBeNull()
    expect(
      within(header.getByRole('navigation'))
        .getAllByRole('link')
        .map((a) => a.textContent)
    ).toEqual([
      'Home',
      'Model library',
      'Model pricing',
      'Servers',
      'CDN',
      'Media library',
      'API documentation',
      'About',
    ])
    expect(
      header.getByRole('link', { name: 'API documentation' })
    ).toHaveAttribute('href', '/guide')
  }
)
test('the console drawer starts with the public home link', () => {
  render(<MainLinks page='console' pricing compact />)
  expect(screen.getAllByRole('link')[0]).toHaveTextContent('Home')
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
    'href',
    '/'
  )
})

test('guest links use the same public header with phone access and honor hidden pricing', () => {
  render(<Navigation page='other' pricing={false} />)
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
    'href',
    '/'
  )
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in'
  )
  expect(screen.getByRole('link', { name: 'Register now' })).toHaveAttribute(
    'href',
    '/sign-up'
  )
  expect(screen.queryByRole('link', { name: 'Model pricing' })).toBeNull()
})

test('public navigation opens the next page without a document reload and keeps an ordinary URL', async () => {
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <Navigation page='home' pricing />,
  })
  const market = createRoute({
    getParentRoute: () => root,
    path: '/market',
    component: () => <h1>Catalog destination</h1>,
  })
  const router = createRouter({
    routeTree: root.addChildren([index, market]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const user = userEvent.setup()
  render(<RouterProvider router={router} />)
  const link = await screen.findByRole('link', { name: 'Model library' })
  expect(link).toHaveAttribute('href', '/market')
  await user.click(link)
  expect(
    await screen.findByRole('heading', { name: 'Catalog destination' })
  ).toBeVisible()
  expect(router.state.location.pathname).toBe('/market')
})
