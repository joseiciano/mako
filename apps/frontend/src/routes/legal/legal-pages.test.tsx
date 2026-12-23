import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRouter,
} from '@tanstack/react-router'
import { routeTree } from '../../routeTree.gen'

vi.mock('@tanstack/react-router', async function mockRouter(importOriginal) {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()

  return {
    ...actual,
    HeadContent: function HeadContent() {
      return null
    },
  }
})

async function renderAt(path: string) {
  const queryClient = new QueryClient()
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

function hrefOf(name: string): string | null {
  return screen.getByRole('link', { name }).getAttribute('href')
}

describe('legal pages without a session', function () {
  it('renders /privacy with one h1, the draft line and links to terms and home', async function () {
    await renderAt('/privacy')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Privacy policy' }),
    ).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      screen.getByText('Effective [EFFECTIVE DATE]. Draft for legal review.'),
    ).toBeTruthy()
    expect(screen.getAllByText(/\[AI PROVIDER\]/).length).toBeTruthy()
    expect(hrefOf('Mako')).toBe('/')
    expect(screen.getAllByRole('link', { name: 'Terms and conditions' })
      .map(function pick(link) { return link.getAttribute('href') }))
      .toEqual(['/terms', '/terms'])
    expect(hrefOf('Log in')).toBe('/login')
    expect(screen.getByRole('main')).toBeTruthy()
    expect(screen.getAllByRole('banner')).toHaveLength(1)
    expect(screen.getAllByRole('contentinfo')).toHaveLength(1)
  })

  it('renders /terms with one h1, the draft line and links to privacy and home', async function () {
    await renderAt('/terms')

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Terms and conditions',
      }),
    ).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      screen.getByText('Effective [EFFECTIVE DATE]. Draft for legal review.'),
    ).toBeTruthy()
    expect(hrefOf('Mako')).toBe('/')
    expect(
      screen
        .getAllByRole('link', { name: 'Privacy policy' })
        .map(function pick(link) {
          return link.getAttribute('href')
        }),
    ).toEqual(['/privacy', '/privacy', '/privacy'])
    expect(hrefOf('Log in')).toBe('/login')
  })

  it('marks the current legal page in the footer', async function () {
    await renderAt('/terms')
    await screen.findByRole('heading', { level: 1 })

    const footer = screen.getByRole('contentinfo')
    const current = footer.querySelector('[aria-current="page"]')
    expect(current?.textContent).toBe('Terms and conditions')
  })
})
