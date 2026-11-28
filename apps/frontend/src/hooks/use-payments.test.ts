import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { ApiError } from '../lib/http-transport'
import {
  createCheckoutSession,
  createPortalSession,
  fetchSubscription,
  subscriptionQueryKey,
  creditPackagesQueryKey,
  fetchCheckoutSessionStatus,
  fetchCreditPackages,
  fetchPlans,
  isSubscriptionExistsError,
  plansQueryKey,
  useCheckoutSessionStatus,
  useCreateCheckoutSession,
  useCreditPackages,
} from './use-payments'
import { readHeader } from './test-utils/read-header'

const packagesResponseFixture = {
  packages: [
    {
      package_id: 'credits_5',
      display_name: '5 Credits',
      amount_cents: 2500,
      credits_granted: 5,
    },
    {
      package_id: 'credits_10',
      display_name: '10 Credits',
      amount_cents: 4500,
      credits_granted: 10,
    },
  ],
}

function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

describe('use-payments data layer', function usePaymentsSuite() {
  afterEach(function resetEnvironment() {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('exports stable packages query key', function run() {
    expect(creditPackagesQueryKey).toEqual(['payments', 'packages'])
  })

  it('fetches credit packages via GET and parses the response wrapper', async function run() {
    vi.stubEnv('VITE_API_BASE_URL', '')
    vi.stubEnv('VITE_AUTH_BASE_URL', 'https://api.test.local/api/auth')

    const result = await fetchCreditPackages(
      async function mockFetch(input, init) {
        expect(input).toBe('https://api.test.local/api/payments/packages')
        expect(init?.method).toBeUndefined()
        expect(readHeader(init?.headers, 'x-user-id')).toBe(
          '11111111-1111-4111-8111-111111111111',
        )

        return new Response(JSON.stringify(packagesResponseFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    )

    expect(result).toEqual(packagesResponseFixture)
  })

  it('surfaces backend error message for failed package fetch', async function run() {
    await expect(
      fetchCreditPackages(
        async function mockFetch() {
          return new Response(JSON.stringify({ error: 'Payments are unavailable' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          })
        },
      ),
    ).rejects.toThrow('Payments are unavailable')
  })

  it('rejects package payloads that diverge from shared schema', async function run() {
    await expect(
      fetchCreditPackages(
        async function mockFetch() {
          return new Response(
            JSON.stringify({ packages: [{ package_id: '' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        },
      ),
    ).rejects.toThrow()
  })

  it('renders packages into query result for the consumer', async function run() {
    const queryClient = createTestQueryClient()
    vi.stubGlobal(
      'fetch',
      vi.fn(async function mockFetch() {
        return new Response(JSON.stringify(packagesResponseFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    const { result } = renderHook(() => useCreditPackages(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(function waitForData() {
      expect(result.current.isSuccess).toBe(true)
    })

    expect(result.current.data).toEqual(packagesResponseFixture)
  })
  it('posts the catalog lookup_key to the checkout-session endpoint and parses client_secret', async function run() {
    vi.stubEnv('VITE_API_BASE_URL', '')
    vi.stubEnv('VITE_AUTH_BASE_URL', 'https://api.test.local/api/auth')

    const result = await createCheckoutSession(
      { lookup_key: 'credits_10' },
      async function mockFetch(input, init) {
        expect(input).toBe('https://api.test.local/api/payments/checkout-session')
        expect(init?.method).toBe('POST')
        expect(readHeader(init?.headers, 'content-type')).toBe('application/json')
        expect(JSON.parse((init?.body as string) ?? '{}')).toEqual({
          lookup_key: 'credits_10',
        })
        return new Response(JSON.stringify({ client_secret: 'cs_123_secret' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    )

    expect(result).toEqual({ client_secret: 'cs_123_secret' })
  })

  it('rejects an empty lookup_key before calling fetch', async function run() {
    const fetchSpy = vi.fn()
    await expect(createCheckoutSession({ lookup_key: '' }, fetchSpy)).rejects.toThrow()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('surfaces the backend error message when session creation fails', async function run() {
    await expect(
      createCheckoutSession({ lookup_key: 'nope' }, async function mockFetch() {
        return new Response(JSON.stringify({ error: 'Unknown credit package.' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        })
      }),
    ).rejects.toThrow('Unknown credit package.')
  })

  it('reads checkout session status with the session id URL-encoded in the path', async function run() {
    vi.stubEnv('VITE_API_BASE_URL', '')
    vi.stubEnv('VITE_AUTH_BASE_URL', 'https://api.test.local/api/auth')

    const result = await fetchCheckoutSessionStatus(
      'cs_test_a/b',
      async function mockFetch(input, init) {
        expect(input).toBe(
          'https://api.test.local/api/payments/checkout-session/cs_test_a%2Fb',
        )
        expect(init?.method).toBeUndefined()
        return new Response(
          JSON.stringify({ status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'subscription' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      },
    )

    expect(result).toEqual({ status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'subscription' })
  })

  it('surfaces a 404 for another user\'s session as an error', async function run() {
    await expect(
      fetchCheckoutSessionStatus('cs_other', async function mockFetch() {
        return new Response(JSON.stringify({ error: 'Checkout session not found.' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        })
      }),
    ).rejects.toThrow('Checkout session not found.')
  })

  it('rejects status payloads that diverge from the shared schema', async function run() {
    await expect(
      fetchCheckoutSessionStatus('cs_x', async function mockFetch() {
        return new Response(JSON.stringify({ status: 'weird', payment_status: 'paid', fulfilled: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    ).rejects.toThrow()
  })

  it('useCreateCheckoutSession resolves with the client secret', async function run() {
    const queryClient = createTestQueryClient()
    vi.stubGlobal(
      'fetch',
      vi.fn(async function mockFetch() {
        return new Response(JSON.stringify({ client_secret: 'cs_ok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )
    const { result } = renderHook(() => useCreateCheckoutSession(), {
      wrapper: createWrapper(queryClient),
    })
    result.current.mutate({ lookup_key: 'credits_10' })
    await waitFor(function waitForMutation() {
      expect(result.current.isSuccess).toBe(true)
    })
    expect(result.current.data).toEqual({ client_secret: 'cs_ok' })
  })

  it('useCheckoutSessionStatus stays idle without a session id and does not retry failures', async function run() {
    const queryClient = createTestQueryClient()
    const fetchMock = vi.fn(async function mockFetch() {
      return new Response(JSON.stringify({ error: 'Checkout session not found.' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const idle = renderHook(() => useCheckoutSessionStatus(undefined), {
      wrapper: createWrapper(queryClient),
    })
    expect(idle.result.current.fetchStatus).toBe('idle')
    expect(fetchMock).not.toHaveBeenCalled()

    const { result } = renderHook(() => useCheckoutSessionStatus('cs_other'), {
      wrapper: createWrapper(queryClient),
    })
    await waitFor(function waitForError() {
      expect(result.current.isError).toBe(true)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.error?.message).toBe('Checkout session not found.')
  })
  it('exports a stable subscription query key', function run() {
    expect(subscriptionQueryKey).toEqual(['payments', 'subscription'])
  })

  it('fetches the subscription via GET and parses the state', async function run() {
    vi.stubEnv('VITE_API_BASE_URL', '')
    vi.stubEnv('VITE_AUTH_BASE_URL', 'https://api.test.local/api/auth')
    const subscription = {
      lookup_key: 'plan_pro',
      display_name: 'Pro',
      status: 'active',
      current_period_end: '2026-12-01T00:00:00.000Z',
      cancel_at_period_end: false,
      scheduled_lookup_key: null,
      credits_per_period: 12,
    }

    const result = await fetchSubscription(async function mockFetch(input, init) {
      expect(input).toBe('https://api.test.local/api/payments/subscription')
      expect(init?.method).toBeUndefined()
      return new Response(JSON.stringify({ subscription }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    expect(result).toEqual({ subscription })
  })

  it('returns a null subscription for a non-subscriber', async function run() {
    const result = await fetchSubscription(async function mockFetch() {
      return new Response(JSON.stringify({ subscription: null }), { status: 200 })
    })
    expect(result).toEqual({ subscription: null })
  })

  it('rejects subscription payloads that diverge from the shared schema', async function run() {
    await expect(
      fetchSubscription(async function mockFetch() {
        return new Response(JSON.stringify({ subscription: { lookup_key: '' } }), {
          status: 200,
        })
      }),
    ).rejects.toThrow()
  })

  it('surfaces the backend message for a failed subscription fetch', async function run() {
    await expect(
      fetchSubscription(async function mockFetch() {
        return new Response(JSON.stringify({ error: 'Subscriptions are unavailable' }), {
          status: 503,
        })
      }),
    ).rejects.toThrow('Subscriptions are unavailable')
  })

  it('creates a portal session via POST and returns the url', async function run() {
    vi.stubEnv('VITE_API_BASE_URL', '')
    vi.stubEnv('VITE_AUTH_BASE_URL', 'https://api.test.local/api/auth')

    const result = await createPortalSession(async function mockFetch(input, init) {
      expect(input).toBe('https://api.test.local/api/payments/portal-session')
      expect(init?.method).toBe('POST')
      return new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/x' }), {
        status: 200,
      })
    })

    expect(result).toEqual({ url: 'https://billing.stripe.com/p/session/x' })
  })

  it('throws an ApiError carrying the status for a portal 409', async function run() {
    const failure = await createPortalSession(async function mockFetch() {
      return new Response(JSON.stringify({ error: 'No billing account.', code: 'no_customer' }), {
        status: 409,
      })
    }).catch(function capture(error: unknown) {
      return error
    })

    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).status).toBe(409)
    expect((failure as ApiError).message).toBe('No billing account.')
  })

  it('rejects a portal response without a valid url', async function run() {
    await expect(
      createPortalSession(async function mockFetch() {
        return new Response(JSON.stringify({ url: 'not-a-url' }), { status: 200 })
      }),
    ).rejects.toThrow()
  })

  it('exports a stable plans query key', function run() {
    expect(plansQueryKey).toEqual(['payments', 'plans'])
  })

  it('fetches the plans via GET and parses the list', async function run() {
    vi.stubEnv('VITE_API_BASE_URL', '')
    vi.stubEnv('VITE_AUTH_BASE_URL', 'https://api.test.local/api/auth')
    const body = {
      plans: [
        {
          lookup_key: 'mako_plan_practice_monthly',
          display_name: 'Practice',
          amount_cents: 1500,
          credits_per_period: 4,
          interval: 'month',
        },
      ],
    }

    const result = await fetchPlans(async function mockFetch(input) {
      expect(input).toBe('https://api.test.local/api/payments/plans')
      return new Response(JSON.stringify(body), { status: 200 })
    })

    expect(result).toEqual(body)
  })

  it('rejects plan payloads that diverge from the shared schema', async function run() {
    await expect(
      fetchPlans(async function mockFetch() {
        return new Response(JSON.stringify({ plans: [{ lookup_key: 'x' }] }), { status: 200 })
      }),
    ).rejects.toThrow()
  })

  it('surfaces the backend message for a failed plans fetch', async function run() {
    await expect(
      fetchPlans(async function mockFetch() {
        return new Response(JSON.stringify({ error: 'Plans unavailable' }), { status: 503 })
      }),
    ).rejects.toThrow('Plans unavailable')
  })

  it('throws an ApiError recognised as subscription_exists for a checkout 409', async function run() {
    const failure = await createCheckoutSession(
      { lookup_key: 'mako_plan_practice_monthly' },
      async function mockFetch() {
        return new Response(JSON.stringify({ error: 'subscription_exists' }), { status: 409 })
      },
    ).catch(function capture(error: unknown) {
      return error
    })

    expect(failure).toBeInstanceOf(ApiError)
    expect(isSubscriptionExistsError(failure)).toBe(true)
    expect(isSubscriptionExistsError(new ApiError('subscription_exists', 500))).toBe(false)
    expect(isSubscriptionExistsError(new ApiError('Other', 409))).toBe(false)
    expect(isSubscriptionExistsError(new Error('subscription_exists'))).toBe(false)
  })
})
