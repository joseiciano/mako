import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BillingCheckoutReturn } from './billing-checkout-return-smart'

const mocks = vi.hoisted(function createMocks() {
  return { status: vi.fn(), polling: vi.fn(), account: vi.fn(), subscription: vi.fn() }
})

vi.mock('#/hooks/use-payments', async function mockPayments(importOriginal) {
  const actual = await importOriginal<typeof import('#/hooks/use-payments')>()
  return {
    subscriptionQueryKey: actual.subscriptionQueryKey,
    useCheckoutSessionStatus: mocks.status,
    useSubscription: mocks.subscription,
  }
})
vi.mock('#/hooks/use-account', function mockAccount() {
  return { accountQueryKey: ['account'], useAccount: mocks.account }
})
vi.mock('#/hooks/use-fulfillment-polling', function mockPolling() {
  return { useFulfillmentPolling: mocks.polling }
})

function queryResult(overrides: Record<string, unknown>) {
  return {
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  }
}

function renderReturn(sessionId = 'cs_test_123') {
  const queryClient = new QueryClient()
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  const onDismiss = vi.fn()
  render(
    <QueryClientProvider client={queryClient}>
      <BillingCheckoutReturn sessionId={sessionId} onDismiss={onDismiss} />
    </QueryClientProvider>,
  )
  return { onDismiss, invalidate }
}

describe('BillingCheckoutReturn', function billingCheckoutReturnSuite() {
  beforeEach(function resetMocks() {
    mocks.status.mockReset()
    mocks.polling.mockReset().mockReturnValue({ phase: 'polling' })
    mocks.account.mockReset().mockReturnValue({ data: { credits: 20 } })
    mocks.subscription.mockReset().mockReturnValue({ data: undefined })
  })

  it('reads the status of the returned session', function run() {
    mocks.status.mockReturnValue(queryResult({ isPending: true }))
    renderReturn('cs_test_abc')
    expect(mocks.status).toHaveBeenCalledWith('cs_test_abc')
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout|checking/i)
  })

  it('complete: shows pending-fulfillment and starts balance polling', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' } }),
    )
    renderReturn()
    expect(screen.getByRole('status')).toHaveTextContent(/payment received, credits on the way/i)
    expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true }))
  })

  it('complete: shows the new balance after polling sees it', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' } }),
    )
    mocks.polling.mockReturnValue({ phase: 'updated', credits: 20 })
    renderReturn()
    expect(screen.getByRole('status')).toHaveTextContent(/your balance is 20 credits/i)
  })

  it('complete: refetches balances from the check-balance control after a timeout', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' } }),
    )
    mocks.polling.mockReturnValue({ phase: 'timed-out' })
    const { invalidate } = renderReturn()
    fireEvent.click(screen.getByRole('button', { name: /check balance now/i }))
    expect(invalidate).toHaveBeenCalled()
  })

  it('open: shows a start-again notice, no form and no polling', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'open', payment_status: 'unpaid', fulfilled: false, mode: 'payment' } }),
    )
    renderReturn()
    expect(screen.getByRole('status')).toHaveTextContent(/not completed/i)
    expect(screen.getByRole('status')).toHaveTextContent(/choose a pack/i)
    expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
  })

  it('expired: shows an error and Start over dismisses the return', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'expired', payment_status: 'unpaid', fulfilled: false, mode: 'payment' } }),
    )
    const { onDismiss } = renderReturn()
    expect(screen.getByRole('alert')).toHaveTextContent(/expired/i)
    fireEvent.click(screen.getByRole('button', { name: /start over/i }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it("another user's session (404) shows the error and retry re-reads the status", function run() {
    const refetch = vi.fn()
    mocks.status.mockReturnValue(
      queryResult({
        isError: true,
        error: new Error('Checkout session not found.'),
        refetch,
      }),
    )
    renderReturn()
    expect(screen.getByRole('alert')).toHaveTextContent('Checkout session not found.')
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('lets the buyer dismiss the return from the cancel control', function run() {
    mocks.status.mockReturnValue(
      queryResult({ isError: true, error: new Error('Nope') }),
    )
    const { onDismiss } = renderReturn()
    fireEvent.click(screen.getByRole('button', { name: /^dismiss$/i }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('complete + paid + fulfilled: shows credits added with the refreshed balance at once and does not poll', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'payment' } }),
    )
    const { invalidate } = renderReturn()
    expect(screen.getByRole('status')).toHaveTextContent(/credits added/i)
    expect(screen.getByRole('status')).toHaveTextContent(/your balance is 20 credits/i)
    expect(screen.getByRole('status')).not.toHaveTextContent(/on the way/i)
    expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
    const keys = invalidate.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))
    expect(keys).toContain(JSON.stringify(['account']))
  })

  it('complete + unpaid: shows the processing message, no on-the-way text and no polling', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'unpaid', fulfilled: false, mode: 'payment' } }),
    )
    renderReturn()
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent('Your payment is processing. Credits are added once it settles.')
    expect(region).not.toHaveTextContent(/on the way/i)
    expect(region).not.toHaveTextContent(/refresh later/i)
    expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
  })

  it('complete + paid + not fulfilled keeps polling', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' } }),
    )
    renderReturn()
    expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true }))
  })

  it('Done refreshes the balance queries then dismisses the return', function run() {
    mocks.status.mockReturnValue(
      queryResult({ data: { status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' } }),
    )
    const { onDismiss, invalidate } = renderReturn()
    invalidate.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }))
    expect(invalidate).toHaveBeenCalled()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('labels the dismiss control Dismiss on failure instead of Cancel purchase', function run() {
    mocks.status.mockReturnValue(queryResult({ isError: true, error: new Error('Nope') }))
    renderReturn()
    expect(screen.getByRole('button', { name: /^dismiss$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /cancel purchase/i })).not.toBeInTheDocument()
  })

  describe('for a subscription session', function planReturnSuite() {
    const notFulfilled = {
      status: 'complete',
      payment_status: 'paid',
      fulfilled: false,
      mode: 'subscription',
    }
    const fulfilled = { ...notFulfilled, fulfilled: true }

    it('not fulfilled: polls the subscription and the balance', function run() {
      mocks.status.mockReturnValue(queryResult({ data: notFulfilled }))
      renderReturn()
      expect(mocks.polling).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: true, watchSubscription: true }),
      )
      expect(screen.getByRole('status')).toHaveTextContent(/setting up your plan/i)
    })

    it('not fulfilled: shows Subscribed with credits_per_period once polling sees the live plan', function run() {
      mocks.status.mockReturnValue(queryResult({ data: notFulfilled }))
      mocks.polling.mockReturnValue({
        phase: 'updated',
        credits: 24,
        subscription: { credits_per_period: 4 },
      })
      renderReturn()
      expect(screen.getByRole('status')).toHaveTextContent('Subscribed. 4 credits added.')
    })

    it('not fulfilled: shows the set-up message after the 30 s timeout', function run() {
      mocks.status.mockReturnValue(queryResult({ data: notFulfilled }))
      mocks.polling.mockReturnValue({ phase: 'timed-out' })
      renderReturn()
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your plan is being set up. Refresh in a minute.',
      )
    })

    it('fulfilled: shows Subscribed with the plan credits at once and does not poll', function run() {
      mocks.status.mockReturnValue(queryResult({ data: fulfilled }))
      mocks.subscription.mockReturnValue({
        data: { subscription: { credits_per_period: 12 } },
      })
      const { invalidate } = renderReturn()
      expect(screen.getByRole('status')).toHaveTextContent('Subscribed. 12 credits added.')
      expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
      const keys = invalidate.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))
      expect(keys).toContain(JSON.stringify(['payments', 'subscription']))
    })

    it('fulfilled: does not claim a credit count before the subscription is known', function run() {
      mocks.status.mockReturnValue(queryResult({ data: fulfilled }))
      renderReturn()
      expect(screen.getByRole('status')).toHaveTextContent('Subscribed. Credits added.')
      expect(screen.getByRole('status')).not.toHaveTextContent(/\b0 credits/)
    })

    it('open: does not poll', function run() {
      mocks.status.mockReturnValue(
        queryResult({
          data: { status: 'open', payment_status: 'unpaid', fulfilled: false, mode: 'subscription' },
        }),
      )
      renderReturn()
      expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }))
    })
  })

  it('a pack session keeps polling without watching the subscription', function run() {
    mocks.status.mockReturnValue(
      queryResult({
        data: { status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' },
      }),
    )
    renderReturn()
    expect(mocks.polling).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: true, watchSubscription: false }),
    )
  })
})
