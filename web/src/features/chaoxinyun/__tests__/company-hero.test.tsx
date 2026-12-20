import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { expect, it, vi } from 'vitest'

import { AboutPage } from '../business'
import { Hero } from '../home'

vi.mock('../index', () => ({
  Portal: ({ reader: Reader }: { reader: ComponentType }) => <Reader />,
}))
vi.mock('@/hooks/use-api-origin', () => ({
  useAPIOrigin: () => 'https://chaoxinyun.com',
}))

it('crossfades in place and exposes just one interactive scene at a time', () => {
  const { container } = render(<Hero />)
  const next = screen.getByRole('button', { name: 'Next slide' })
  const scenes = container.querySelectorAll('.cx-scene')
  expect(scenes).toHaveLength(3)
  for (const index of [0, 1, 2, 0]) {
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1 }).closest('.cx-scene')).toBe(
      scenes[index]
    )
    expect(
      container.querySelectorAll('.cx-scene[inert][aria-hidden="true"]')
    ).toHaveLength(2)
    fireEvent.click(next)
  }
})
it('publishes the supplied company profile, scenes and original telecom permit', () => {
  const { container } = render(<AboutPage />)
  expect(container.querySelector('.cx-business.cx-company')).toBeNull()
  expect(container.querySelector('.cx-company-profile')).toBeInTheDocument()
  expect(container.textContent).toMatch(/2022/)
  expect(container.textContent).toContain('150+')
  expect(container.textContent).toMatch(/10\s*Tbps/)
  expect(container.textContent).toContain('B1-20233024')
  expect(container.textContent).toContain('2028')
  for (const scene of ['campus', 'entry', 'workplace', 'datacenter']) {
    expect(
      container.querySelector(`img[src="/cxy/company/${scene}.webp"]`)
    ).toBeInTheDocument()
  }
  expect(
    container.querySelector('a[href="/cxy/company/telecom-permit.jpg"]')
  ).toBeInTheDocument()
})
