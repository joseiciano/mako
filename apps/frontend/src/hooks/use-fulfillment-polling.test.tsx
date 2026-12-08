import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountQueryKey } from './use-account'
import { subscriptionQueryKey } from './use-payments'
import { transactionHistoryQueryKey } from './use-transaction-history'
import { useFulfillmentPolling } from './use-fulfillment-polling'

function setup(options: { initialCredits: number; creditsAtFetch: () => number }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const accountFetch = vi.fn(async function fetchAccount() {
    return { credits: options.creditsAtFetch() }
  })
  const historyFetch = vi.fn(async function fetchHistory() {
    return { transactions: [], total: 0 }
  })
  queryClient.setQueryDefaults(accountQueryKey, { queryFn: accountFetch })
  queryClient.setQueryDefaults(transactionHistoryQueryKey, { queryFn: historyFetch })
  queryClient.setQueryData(accountQueryKey, { credits: options.initialCredits })
  queryClient.setQueryData(transactionHistoryQueryKey, { transactions: [], total: 0 })

  const wrapper = function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
  return { queryClient, accountFetch, historyFetch, wrapper }
}

describe('useFulfillmentPolling', function fulfillmentPollingSuite() {
  beforeEach(function useFake() {
    vi.useFakeTimers()
  })
  afterEach(function useReal() {
    vi.useRealTimers()
  })

  it('does nothing while disabled', async function run() {
    const { accountFetch, wrapper } = setup({ initialCredits: 5, creditsAtFetch: () => 5 })
    const { result } = renderHook(() => useFulfillmentPolling({ enabled: false }), { wrapper })
    await act(async function advance() {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(accountFetch).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('polling')
  })

  it('invalidates account and history queries when it starts', async function run() {
    const { queryClient, wrapper } = setup({ initialCredits: 5, creditsAtFetch: () => 5 })
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useFulfillmentPolling({ enabled: true }), { wrapper })
    const keys = spy.mock.calls.map(function key(call) {
      return JSON.stringify(call[0]?.queryKey)
    })
    expect(keys).toContain(JSON.stringify(accountQueryKey))
    expect(keys).toContain(JSON.stringify(transactionHistoryQueryKey))
  })

  it('polls every 2 s and stops once the balance changes', async function run() {
    let credits = 5
    const { accountFetch, wrapper } = setup({
      initialCredits: 5,
      creditsAtFetch: () => credits,
    })
    const { result } = renderHook(() => useFulfillmentPolling({ enabled: true }), { wrapper })
    await act(async function settle() {
      await vi.advanceTimersByTimeAsync(0)
    })
    accountFetch.mockClear()

    await act(async function tick1() {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(accountFetch).toHaveBeenCalledTimes(1)
    expect(result.current.phase).toBe('polling')

    credits = 15
    await act(async function tick2() {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(result.current.phase).toBe('updated')
    expect(result.current.credits).toBe(15)

    const callsAtStop = accountFetch.mock.calls.length
    await act(async function afterStop() {
      await vi.advanceTimersByTimeAsync(40_000)
    })
    expect(accountFetch).toHaveBeenCalledTimes(callsAtStop)
    expect(result.current.phase).toBe('updated')
  })

  it('gives up after 30 s with the timed-out phase and stops polling', async function run() {
    const { accountFetch, wrapper } = setup({ initialCredits: 5, creditsAtFetch: () => 5 })
    const { result } = renderHook(() => useFulfillmentPolling({ enabled: true }), { wrapper })
    await act(async function nearEnd() {
      await vi.advanceTimersByTimeAsync(29_000)
    })
    expect(result.current.phase).toBe('polling')

    await act(async function pastEnd() {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(result.current.phase).toBe('timed-out')

    const callsAtStop = accountFetch.mock.calls.length
    await act(async function afterStop() {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(accountFetch).toHaveBeenCalledTimes(callsAtStop)
  })

  it('stops polling on unmount', async function run() {
    const { accountFetch, wrapper } = setup({ initialCredits: 5, creditsAtFetch: () => 5 })
    const { unmount } = renderHook(() => useFulfillmentPolling({ enabled: true }), { wrapper })
    await act(async function settle() {
      await vi.advanceTimersByTimeAsync(0)
    })
    unmount()
    accountFetch.mockClear()
    await act(async function advance() {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(accountFetch).not.toHaveBeenCalled()
  })
})

type SubscriptionRow = { status: string; credits_per_period: number } | null

function setupPlan(options: {
  initialCredits: number
  creditsAtFetch: () => number
  subscriptionAtFetch: () => SubscriptionRow
}) {
  const base = setup(options)
  const subscriptionFetch = vi.fn(async function fetchSubscription() {
    return { subscription: options.subscriptionAtFetch() }
  })
  base.queryClient.setQueryDefaults(subscriptionQueryKey, { queryFn: subscriptionFetch })
  base.queryClient.setQueryData(subscriptionQueryKey, { subscription: null })
  return { ...base, subscriptionFetch }
}

const liveRow = { status: 'active', credits_per_period: 4 }

describe('useFulfillmentPolling for a subscription', function planPollingSuite() {
  beforeEach(function useFake() {
    vi.useFakeTimers()
  })
  afterEach(function useReal() {
    vi.useRealTimers()
  })

  it('polls the subscription and the account every 2 s', async function run() {
    const { accountFetch, subscriptionFetch, wrapper } = setupPlan({
      initialCredits: 5,
      creditsAtFetch: () => 5,
      subscriptionAtFetch: () => null,
    })
    renderHook(() => useFulfillmentPolling({ enabled: true, watchSubscription: true }), { wrapper })
    await act(async function settle() {
      await vi.advanceTimersByTimeAsync(0)
    })
    accountFetch.mockClear()
    subscriptionFetch.mockClear()

    await act(async function sixSeconds() {
      await vi.advanceTimersByTimeAsync(6000)
    })

    expect(accountFetch).toHaveBeenCalledTimes(3)
    expect(subscriptionFetch).toHaveBeenCalledTimes(3)
  })

  it('stops with the subscription once it is live and the balance has increased', async function run() {
    let credits = 5
    let subscription: SubscriptionRow = null
    const { accountFetch, subscriptionFetch, wrapper } = setupPlan({
      initialCredits: 5,
      creditsAtFetch: () => credits,
      subscriptionAtFetch: () => subscription,
    })
    const { result } = renderHook(
      () => useFulfillmentPolling({ enabled: true, watchSubscription: true }),
      { wrapper },
    )
    await act(async function settle() {
      await vi.advanceTimersByTimeAsync(0)
    })

    credits = 9
    subscription = liveRow
    await act(async function tick() {
      await vi.advanceTimersByTimeAsync(2000)
    })

    expect(result.current.phase).toBe('updated')
    expect(result.current.credits).toBe(9)
    expect(result.current.subscription).toMatchObject({ credits_per_period: 4 })

    const accountCalls = accountFetch.mock.calls.length
    const subscriptionCalls = subscriptionFetch.mock.calls.length
    await act(async function afterStop() {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(accountFetch).toHaveBeenCalledTimes(accountCalls)
    expect(subscriptionFetch).toHaveBeenCalledTimes(subscriptionCalls)
  })

  it('keeps polling when the balance rose but the subscription is not live yet', async function run() {
    const { wrapper } = setupPlan({
      initialCredits: 5,
      creditsAtFetch: () => 9,
      subscriptionAtFetch: () => ({ status: 'incomplete', credits_per_period: 4 }),
    })
    const { result } = renderHook(
      () => useFulfillmentPolling({ enabled: true, watchSubscription: true }),
      { wrapper },
    )
    await act(async function advance() {
      await vi.advanceTimersByTimeAsync(10_000)
    })

    expect(result.current.phase).toBe('polling')
  })

  it('keeps polling when the subscription is live but the balance has not increased', async function run() {
    const { wrapper } = setupPlan({
      initialCredits: 5,
      creditsAtFetch: () => 5,
      subscriptionAtFetch: () => liveRow,
    })
    const { result } = renderHook(
      () => useFulfillmentPolling({ enabled: true, watchSubscription: true }),
      { wrapper },
    )
    await act(async function advance() {
      await vi.advanceTimersByTimeAsync(10_000)
    })

    expect(result.current.phase).toBe('polling')
  })

  it('gives up after 30 s with the timed-out phase and stops polling', async function run() {
    const { subscriptionFetch, wrapper } = setupPlan({
      initialCredits: 5,
      creditsAtFetch: () => 5,
      subscriptionAtFetch: () => null,
    })
    const { result } = renderHook(
      () => useFulfillmentPolling({ enabled: true, watchSubscription: true }),
      { wrapper },
    )
    await act(async function nearEnd() {
      await vi.advanceTimersByTimeAsync(29_000)
    })
    expect(result.current.phase).toBe('polling')

    await act(async function pastEnd() {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(result.current.phase).toBe('timed-out')

    const calls = subscriptionFetch.mock.calls.length
    await act(async function afterStop() {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(subscriptionFetch).toHaveBeenCalledTimes(calls)
  })

  it('does not read the subscription for a pack purchase', async function run() {
    const { subscriptionFetch, wrapper } = setupPlan({
      initialCredits: 5,
      creditsAtFetch: () => 5,
      subscriptionAtFetch: () => liveRow,
    })
    renderHook(() => useFulfillmentPolling({ enabled: true }), { wrapper })
    await act(async function advance() {
      await vi.advanceTimersByTimeAsync(6000)
    })

    expect(subscriptionFetch).not.toHaveBeenCalled()
  })
})
