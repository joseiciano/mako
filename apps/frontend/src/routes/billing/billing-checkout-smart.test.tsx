import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { readCheckoutKind } from './billing-checkout-kind'
import { ApiError } from '#/lib/http-transport'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BillingCheckout } from './billing-checkout-smart'

type FormProps = {
  onReady?: () => void
  onConfirm?: (event: unknown) => Promise<void>
  onLoadError?: (event: { error: { message: string } }) => void
}
type MutateCallbacks = {
  onSuccess: (result: { client_secret: string }) => void
  onError: (error: Error) => void
}

const mocks = vi.hoisted(function createMocks() {
  return {
    getStripeLoader: vi.fn(),
    mutate: vi.fn(),
    confirm: vi.fn(),
    sessionStatus: vi.fn(),
    providerOptions: vi.fn(),
    formProps: { current: {} as FormProps },
    formMounts: vi.fn(),
    polling: vi.fn(),
  }
})

vi.mock('@stripe/react-stripe-js/checkout', function mockCheckout() {
  return {
    CheckoutFormProvider: function MockProvider(props: {
      options: unknown
      children: React.ReactNode
    }) {
      mocks.providerOptions(props.options)
      return <div data-testid="provider">{props.children}</div>
    },
    CheckoutForm: function MockForm(props: FormProps) {
      React.useEffect(function trackMount() {
        mocks.formMounts()
      }, [])
      mocks.formProps.current = props
      return <div data-testid="checkout-form">form</div>
    },
    useCheckoutForm: function useCheckoutFormMock() {
      return {
        type: 'success',
        checkout: {
          confirm: mocks.confirm,
          get status() {
            return mocks.sessionStatus()
          },
        },
      }
    },
  }
})
vi.mock('#/lib/stripe', function mockStripeLib() {
  return { getStripeLoader: mocks.getStripeLoader }
})
vi.mock('#/hooks/use-payments', async function mockPayments(importOriginal) {
  const actual = await importOriginal<typeof import('#/hooks/use-payments')>()
  return {
    isSubscriptionExistsError: actual.isSubscriptionExistsError,
    subscriptionQueryKey: actual.subscriptionQueryKey,
    useCreateCheckoutSession: () => ({ mutate: mocks.mutate }),
  }
})
vi.mock('#/hooks/use-fulfillment-polling', function mockPolling() {
  return { useFulfillmentPolling: mocks.polling }
})

function renderCheckout(
  overrides: Partial<React.ComponentProps<typeof BillingCheckout>> = {},
) {
  const queryClient = new QueryClient()
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  const onCancel = overrides.onCancel ?? vi.fn()
  render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <BillingCheckout
          kind="pack"
          lookupKey="credits_10"
          packageName="10 Credits"
          packageAmountLabel="$45.00"
          {...overrides}
          onCancel={onCancel}
        />
      </QueryClientProvider>
    </React.StrictMode>,
  )
  return { invalidate, onCancel }
}

function resolveSession(secret = 'cs_test_secret') {
  const callbacks = mocks.mutate.mock.calls.at(-1)?.[1] as MutateCallbacks
  act(function resolve() {
    callbacks.onSuccess({ client_secret: secret })
  })
}

async function reachReady() {
  resolveSession()
  act(function ready() {
    mocks.formProps.current.onReady?.()
  })
}

describe('BillingCheckout status machine', function billingCheckoutSuite() {
  beforeEach(function resetMocks() {
    mocks.getStripeLoader.mockReset().mockReturnValue(Promise.resolve({}))
    mocks.mutate.mockReset()
    mocks.confirm.mockReset()
    mocks.sessionStatus.mockReset().mockReturnValue({ type: 'open' })
    mocks.providerOptions.mockReset()
    mocks.formMounts.mockReset()
    mocks.polling.mockReset().mockReturnValue({ phase: 'polling' })
    mocks.formProps.current = {}
  })

  it('shows a setup error and starts no session when Stripe is not configured', function run() {
    mocks.getStripeLoader.mockReturnValue(null)
    renderCheckout()
    expect(screen.getByRole('alert')).toHaveTextContent(/temporarily unavailable/i)
    expect(mocks.mutate).not.toHaveBeenCalled()
  })

  it('creates exactly one session for the lookup key and shows loading-session', function run() {
    renderCheckout()
    expect(mocks.mutate).toHaveBeenCalledTimes(1)
    expect(mocks.mutate.mock.calls[0][0]).toEqual({ lookup_key: 'credits_10' })
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout/i)
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()
  })

  it('mounts the embedded form with the client secret and appearance, still loading until it is ready', function run() {
    renderCheckout()
    resolveSession('cs_abc_secret')
    expect(screen.getByTestId('checkout-form')).toBeInTheDocument()
    expect(mocks.providerOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        clientSecret: 'cs_abc_secret',
        appearance: expect.objectContaining({ theme: 'night' }),
      }),
    )
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout/i)
  })

  it('moves to ready when the form reports ready', async function run() {
    renderCheckout()
    await reachReady()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('confirms with the form event and redirect if_required, then shows pending-fulfillment', async function run() {
    let finish: (value: unknown) => void = () => {}
    mocks.confirm.mockReturnValue(
      new Promise(function pending(resolve) {
        finish = resolve
      }),
    )
    renderCheckout()
    await reachReady()

    const event = { source: 'checkout-form-pay-button', paymentMethodType: 'card' }
    await act(async function submit() {
      void mocks.formProps.current.onConfirm?.(event)
    })
    expect(mocks.confirm).toHaveBeenCalledWith({
      formConfirmEvent: event,
      redirect: 'if_required',
    })
    expect(screen.getByRole('status')).toHaveTextContent(/confirming your payment/i)
    expect(mocks.polling).not.toHaveBeenCalledWith(expect.objectContaining({ enabled: true }))

    await act(async function succeed() {
      finish({ type: 'success', session: {} })
    })
    expect(screen.getByRole('status')).toHaveTextContent(/payment received, credits on the way/i)
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()
    expect(mocks.polling).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true }))
  })

  it('shows the new balance when polling reports the credits landed', async function run() {
    mocks.confirm.mockResolvedValue({ type: 'success', session: {} })
    mocks.polling.mockReturnValue({ phase: 'updated', credits: 15 })
    renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    expect(screen.getByRole('status')).toHaveTextContent(/your balance is 15 credits/i)
  })

  it('shows the refresh-later message when polling times out and refetches on demand', async function run() {
    mocks.confirm.mockResolvedValue({ type: 'success', session: {} })
    mocks.polling.mockReturnValue({ phase: 'timed-out' })
    const { invalidate } = renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    expect(screen.getByRole('status')).toHaveTextContent(/refresh later/i)
    fireEvent.click(screen.getByRole('button', { name: /check balance now/i }))
    const keys = invalidate.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))
    expect(keys).toContain(JSON.stringify(['account']))
  })

  it('shows the Stripe error message on a failed confirm and retries in place without remounting the form', async function run() {
    mocks.confirm.mockResolvedValue({
      type: 'error',
      error: { message: 'Your card was declined.' },
    })
    renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Your card was declined.')
    expect(screen.getByTestId('checkout-form')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mocks.formMounts.mock.calls.length).toBeLessThanOrEqual(2)
    expect(mocks.mutate).toHaveBeenCalledTimes(1)
  })

  it('shows a generic failure when confirm rejects', async function run() {
    mocks.confirm.mockRejectedValue(new Error('network down'))
    renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't process your payment/i)
  })

  it('fails when the form cannot load', async function run() {
    renderCheckout()
    resolveSession()
    act(function loadError() {
      mocks.formProps.current.onLoadError?.({ error: { message: 'Form failed to load.' } })
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Form failed to load.')
  })

  it('shows session creation errors and creates a fresh session on retry', function run() {
    renderCheckout()
    const callbacks = mocks.mutate.mock.calls[0][1] as MutateCallbacks
    act(function reject() {
      callbacks.onError(new Error('Unknown credit package.'))
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Unknown credit package.')
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(mocks.mutate).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout/i)
  })

  it('calls onCancel from the cancel control', function run() {
    const { onCancel } = renderCheckout()
    fireEvent.click(screen.getByRole('button', { name: /cancel purchase/i }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('starts a fresh session on Try again when confirm failed because the session expired', async function run() {
    mocks.confirm.mockResolvedValue({ type: 'error', error: { code: null, message: 'Something went wrong.' } })
    mocks.sessionStatus.mockReturnValue({ type: 'expired' })
    renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/expired/i)

    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(mocks.mutate).toHaveBeenCalledTimes(2)
    expect(mocks.mutate.mock.calls[1][0]).toEqual({ lookup_key: 'credits_10' })
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout/i)

    resolveSession('cs_fresh_secret')
    expect(mocks.providerOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientSecret: 'cs_fresh_secret' }),
    )
  })

  it('keeps Try again in place for an ordinary declined card', async function run() {
    mocks.confirm.mockResolvedValue({
      type: 'error',
      error: { code: 'paymentFailed', message: 'Your card was declined.', paymentFailed: { declineCode: null } },
    })
    renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(mocks.mutate).toHaveBeenCalledTimes(1)
  })

  it('starts a fresh session on Try again after the form failed to load', async function run() {
    renderCheckout()
    resolveSession()
    act(function loadError() {
      mocks.formProps.current.onLoadError?.({ error: { message: 'Form failed to load.' } })
    })
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(mocks.mutate).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout/i)
  })

  it('Done refreshes the balance and history queries before closing', async function run() {
    mocks.confirm.mockResolvedValue({ type: 'success', session: {} })
    const { invalidate, onCancel } = renderCheckout()
    await reachReady()
    await act(async function submit() {
      await mocks.formProps.current.onConfirm?.({})
    })
    invalidate.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }))
    const keys = invalidate.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))
    expect(keys).toContain(JSON.stringify(['account']))
    expect(keys).toContain(JSON.stringify(['account', 'transactions']))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('creates the session with the plan lookup key for a plan checkout', function run() {
    renderCheckout({
      kind: 'plan',
      lookupKey: 'mako_plan_practice_monthly',
      packageName: 'Practice',
      packageAmountLabel: '$15.00 per month',
    })
    expect(mocks.mutate).toHaveBeenCalledTimes(1)
    expect(mocks.mutate.mock.calls[0][0]).toEqual({ lookup_key: 'mako_plan_practice_monthly' })
    expect(screen.getByText('Practice')).toBeInTheDocument()
  })

  it('reports a subscription_exists 409 to the parent instead of showing a failure', function run() {
    const onSubscriptionExists = vi.fn()
    renderCheckout({ kind: 'plan', lookupKey: 'mako_plan_practice_monthly', onSubscriptionExists })
    const callbacks = mocks.mutate.mock.calls.at(-1)?.[1] as MutateCallbacks
    act(function fail() {
      callbacks.onError(new ApiError('subscription_exists', 409))
    })
    expect(onSubscriptionExists).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('still shows other session errors as a failure', function run() {
    const onSubscriptionExists = vi.fn()
    renderCheckout({ kind: 'plan', lookupKey: 'mako_plan_practice_monthly', onSubscriptionExists })
    const callbacks = mocks.mutate.mock.calls.at(-1)?.[1] as MutateCallbacks
    act(function fail() {
      callbacks.onError(new ApiError('Unable to start your purchase.', 500))
    })
    expect(onSubscriptionExists).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to start your purchase.')
  })

  describe('for a plan', function planSuite() {
    const planOverrides = {
      kind: 'plan' as const,
      lookupKey: 'mako_plan_practice_monthly',
      packageName: 'Practice',
      packageAmountLabel: '$15.00 per month',
    }

    async function confirmPlan() {
      mocks.confirm.mockResolvedValue({ type: 'success', session: {} })
      const rendered = renderCheckout(planOverrides)
      await reachReady()
      await act(async function submit() {
        await mocks.formProps.current.onConfirm?.({})
      })
      return rendered
    }

    it('watches the subscription after confirm, not for a pack', async function run() {
      await confirmPlan()
      expect(mocks.polling).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: true, watchSubscription: true }),
      )
    })

    it('does not watch the subscription for a pack', async function run() {
      mocks.confirm.mockResolvedValue({ type: 'success', session: {} })
      renderCheckout()
      await reachReady()
      await act(async function submit() {
        await mocks.formProps.current.onConfirm?.({})
      })
      expect(mocks.polling).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: true, watchSubscription: false }),
      )
    })

    it('shows Subscribed with credits_per_period when polling finds the live plan', async function run() {
      mocks.polling.mockReturnValue({
        phase: 'updated',
        credits: 29,
        subscription: { credits_per_period: 4 },
      })
      await confirmPlan()
      expect(screen.getByRole('status')).toHaveTextContent('Subscribed. 4 credits added.')
    })

    it('shows the set-up message when polling times out', async function run() {
      mocks.polling.mockReturnValue({ phase: 'timed-out' })
      await confirmPlan()
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your plan is being set up. Refresh in a minute.',
      )
    })

    it('Check again refreshes the subscription along with the balance', async function run() {
      mocks.polling.mockReturnValue({ phase: 'timed-out' })
      const { invalidate } = await confirmPlan()
      invalidate.mockClear()
      fireEvent.click(screen.getByRole('button', { name: /check again/i }))
      const keys = invalidate.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey))
      expect(keys).toContain(JSON.stringify(['payments', 'subscription']))
      expect(keys).toContain(JSON.stringify(['account']))
    })

    it('remembers the checkout kind so a redirect return can tell a plan from a pack', function run() {
      renderCheckout(planOverrides)
      expect(readCheckoutKind()).toBe('plan')
    })
  })
})
