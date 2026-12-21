import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { FeaturedModels } from '../featured-models'

it('keeps long IDs intact, links to the same model and requires no automatic rotation', () => {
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
