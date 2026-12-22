import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { FeaturedModels } from '../featured-models'

it('keeps long IDs intact, links to the same model and allows manual rotation', () => {
  const id = 'doubao-seedance-2-5-flash-261115-betydance'
  const { rerender } = render(<FeaturedModels models={[id, 'studio/model']} />)
  expect(screen.getByText(id)).toBeVisible()
  const view = () => screen.getByRole('link', { name: 'View model' })
  expect(view()).toHaveAttribute('href', `/pricing/${id}`)
  fireEvent.click(screen.getByRole('button', { name: 'Next model' }))
  expect(view()).toHaveAttribute('href', '/pricing/studio%2Fmodel')
  expect(
    screen.getByRole('link', { name: 'Model documentation' })
  ).toHaveAttribute('href', '/guide/models/studio%2Fmodel')
  fireEvent.click(screen.getByRole('button', { name: 'Previous model' }))
  expect(view()).toHaveAttribute('href', `/pricing/${id}`)
  rerender(<FeaturedModels models={['other']} />)
  expect(screen.queryByText(id)).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Next model' })
  ).not.toBeInTheDocument()
  expect(view()).toHaveAttribute('href', '/pricing/other')
  rerender(<FeaturedModels models={[]} />)
  expect(screen.getByRole('link', { name: 'View guide' })).toHaveAttribute(
    'href',
    '/guide/quickstart'
  )
  expect(
    screen.queryByRole('link', { name: 'View model' })
  ).not.toBeInTheDocument()
})

it('cycles only the five newest unique listings at three second intervals', () => {
  vi.useFakeTimers()
  const view = () => screen.getByRole('link', { name: 'View model' })
  const tick = (n: number) =>
    act(() => {
      vi.advanceTimersByTime(n)
    })
  const { unmount, rerender } = render(
    <FeaturedModels
      models={['newest', 'newest', 'second', 'third', 'fourth', 'fifth', 'old']}
    />
  )
  try {
    expect(screen.getByText('1 / 5')).toBeVisible()
    tick(2999)
    expect(view()).toHaveAttribute('href', '/pricing/newest')
    tick(1)
    expect(view()).toHaveAttribute('href', '/pricing/second')
    tick(9000)
    expect(view()).toHaveAttribute('href', '/pricing/fifth')
    tick(3000)
    expect(view()).toHaveAttribute('href', '/pricing/newest')
    fireEvent.click(screen.getByRole('button', { name: 'Previous model' }))
    expect(view()).toHaveAttribute('href', '/pricing/fifth')
    rerender(<FeaturedModels models={['only']} />)
    tick(3000)
    expect(view()).toHaveAttribute('href', '/pricing/only')
    expect(screen.queryByText('1 / 5')).not.toBeInTheDocument()
  } finally {
    unmount()
    vi.useRealTimers()
  }
})
