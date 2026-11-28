import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountQueryKey } from './use-account'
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
