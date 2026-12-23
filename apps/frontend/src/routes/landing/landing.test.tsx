import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { routeTree } from '../../routeTree.gen'
import { CATALOG } from '@mako/shared'
import { PricingSection } from './pricing-section'

vi.mock('@tanstack/react-router', async function mockRouter(importOriginal) {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()

  return {
    ...actual,
    HeadContent: function HeadContent() {
      return null
    },
  }
})

async function renderLanding() {
  const queryClient = new QueryClient()
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
}

function hrefs(name: string): (string | null)[] {
  return screen.getAllByRole('link', { name }).map(function pick(link) {
    return link.getAttribute('href')
  })
}

describe('landing page at /', function () {
  it('renders one h1, no health text and every section anchor', async function () {
    await renderLanding()

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      screen.getByRole('heading', { level: 1 }).textContent,
    ).toContain('Interviews have changed.')
    expect(document.body.textContent).not.toMatch(/health|Go to Dashboard/i)
    for (const id of ['how', 'pricing', 'interviewers', 'faq', 'report']) {
      expect(document.getElementById(id)).toBeTruthy()
    }
    expect(screen.getAllByRole('main')).toHaveLength(1)
  })

  it('links calls to action, header and footer to the right routes', async function () {
    await renderLanding()

    expect(hrefs('Start with a free mock')).toEqual(['/register', '/register'])
    expect(hrefs('Create a free account')).toEqual(['/register'])
    expect(hrefs('Log in')).toEqual(['/login'])
    expect(hrefs('Sign up')).toEqual(['/register'])
    expect(hrefs('Privacy policy')).toEqual(['/privacy'])
    expect(hrefs('Terms and conditions')).toEqual(['/terms'])
    expect(hrefs('How it works')).toEqual(['#how'])
    expect(hrefs('See a sample report')).toEqual(['#report'])
  })

  it('labels the sample report and keeps the free-mock copy', async function () {
    await renderLanding()

    expect(screen.getByText(/^Sample report/)).toBeTruthy()
    expect(screen.getAllByText('First one free')).toHaveLength(2)
  })

  it('expands FAQ answers on click and mentions the monthly plans', async function () {
    await renderLanding()

    const question = screen.getByText('Do I need a subscription?')
    const item = question.closest('details') as HTMLDetailsElement
    expect(item.open).toBe(false)
    fireEvent.click(question)
    expect(item.open).toBe(true)
    expect(within(item).getByText(/monthly plan/)).toBeTruthy()
  })
})

describe('pricing section', function () {
  it('renders every catalog pack and plan with its price and per-session cost', async function () {
    await renderLanding()

    const pricing = document.getElementById('pricing') as HTMLElement
    expect(within(pricing).getByText('Credit packs')).toBeTruthy()
    expect(within(pricing).getByText('Monthly plans')).toBeTruthy()
    for (const item of CATALOG) {
      const credits =
        item.kind === 'credit_pack'
          ? item.credits_granted
          : item.credits_per_period
      const whole = item.amount_cents % 100 === 0
      const price = (item.amount_cents / 100).toFixed(whole ? 0 : 2)
      const perSession = (item.amount_cents / 100 / credits).toFixed(2)
      const title =
        item.kind === 'credit_pack' ? `${credits} credits` : item.display_name

      expect(within(pricing).getByText(title)).toBeTruthy()
      expect(pricing.textContent).toContain(`$${price}`)
      expect(pricing.textContent).toContain(`$${perSession} per session`)
    }
  })

  it('hides both groups when the lists are empty', async function () {
    const rootRoute = createRootRoute()
    const indexRoute = createRoute({
      getParentRoute: function parent() {
        return rootRoute
      },
      path: '/',
      component: function Component() {
        return <PricingSection packs={[]} plans={[]} />
      },
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    })
    render(<RouterProvider router={router} />)

    await screen.findByText('Start with a free mock')
    expect(screen.queryByText('Credit packs')).toBeNull()
    expect(screen.queryByText('Monthly plans')).toBeNull()
  })

  it('renders pack and plan rows passed in props', async function () {
    const rootRoute = createRootRoute()
    const indexRoute = createRoute({
      getParentRoute: function parent() {
        return rootRoute
      },
      path: '/',
      component: function Component() {
        return (
          <PricingSection
            packs={[
              {
                id: 'p5',
                title: '5 credits',
                price: '$25',
                detail: '$5.00 per session',
              },
            ]}
            plans={[
              {
                id: 'practice',
                name: 'Practice',
                price: '$15',
                period: '/ month',
                detail: '4 credits every month',
              },
            ]}
          />
        )
      },
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    })
    render(<RouterProvider router={router} />)

    expect(await screen.findByText('Credit packs')).toBeTruthy()
    expect(screen.getByText('Monthly plans')).toBeTruthy()
    expect(screen.getByText('5 credits')).toBeTruthy()
    expect(screen.getByText('Practice')).toBeTruthy()
  })
})
