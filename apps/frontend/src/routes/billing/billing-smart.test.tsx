import { fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '#/lib/http-transport'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BillingSmart } from './billing-smart'

const {
  useAccountMock,
  useCreditPackagesMock,
  useSubscriptionMock,
  usePlansMock,
  useCreatePortalSessionMock,
  useTransactionHistoryMock,
  BillingCheckoutMock,
  BillingCheckoutReturnMock,
} = vi.hoisted(function createMocks() {
  return {
    useAccountMock: vi.fn(),
    useCreditPackagesMock: vi.fn(),
    useSubscriptionMock: vi.fn(),
    usePlansMock: vi.fn(function defaultPlans() {
      return {
        data: { plans: [] as unknown[] } as { plans: unknown[] } | undefined,
        isPending: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
        isFetching: false,
      }
    }),
    useCreatePortalSessionMock: vi.fn(),
    useTransactionHistoryMock: vi.fn(),
    BillingCheckoutMock: vi.fn(),
    BillingCheckoutReturnMock: vi.fn(),
  }
})

vi.mock('#/hooks/use-account', function mockUseAccountModule() {
  return {
    useAccount: useAccountMock,
  }
})

vi.mock('#/hooks/use-payments', function mockUsePaymentsModule() {
  return {
    useCreditPackages: useCreditPackagesMock,
    useSubscription: useSubscriptionMock,
    usePlans: usePlansMock,
    useCreatePortalSession: useCreatePortalSessionMock,
  }
})

vi.mock('#/hooks/use-transaction-history', function mockUseTransactionHistoryModule() {
  return {
    useTransactionHistory: useTransactionHistoryMock,
  }
})

vi.mock('./billing-checkout-smart', function mockBillingCheckoutModule() {
  return {
    BillingCheckout: BillingCheckoutMock,
  }
})

vi.mock('./billing-checkout-return-smart', function mockReturnModule() {
  return {
    BillingCheckoutReturn: BillingCheckoutReturnMock,
  }
})

describe('billing-smart query state orchestration', function billingSmartSuite() {
  beforeEach(function resetMocks() {
    useAccountMock.mockReset()
    useCreditPackagesMock.mockReset()
    useSubscriptionMock.mockReset()
    useCreatePortalSessionMock.mockReset()
    useTransactionHistoryMock.mockReset()
    BillingCheckoutMock.mockReset()
    BillingCheckoutReturnMock.mockReset()
    BillingCheckoutReturnMock.mockImplementation(function MockReturn(props) {
      return (
        <div data-testid="billing-return-mock">
          <span>Return for {props.sessionId}</span>
          <button type="button" onClick={props.onDismiss}>
            Dismiss return
          </button>
        </div>
      )
    })
    BillingCheckoutMock.mockImplementation(function MockCheckout(props) {
      return (
        <div data-testid="billing-checkout-mock">
          <button type="button" onClick={props.onCancel}>
            Cancel purchase
          </button>
          <span>Checkout for {props.packageName}</span>
        </div>
      )
    })

    mockPackageQuery({
      data: { packages: packagesFixture() },
    })
    mockTransactionHistoryQuery({
      data: { transactions: [], total: 0 },
    })
    mockSubscriptionQuery({ data: { subscription: null } })
    mockPortalMutation({})
  })

  it('renders loading state while account query is pending', function run() {
    mockAccountQuery({
      isPending: true,
    })

    const html = renderToString(<BillingSmart />)

    expect(html).toContain('Loading billing data...')
  })

  it('renders populated state from successful query results', function run() {
    mockAccountQuery({
      data: createAccountFixture({
        credits: 42,
        freeStandardInterviews: 3,
        freeAiInterviews: 2,
      }),
    })

    const html = renderToString(<BillingSmart />)

    expect(html).toContain('Credits')
    expect(html).toContain('Free Standard Interviews')
    expect(html).toContain('Free AI Interviews')
    expect(html).toMatch(/Credits<\/dt>\s*<dd[^>]*>\s*42\s*<\/dd>/)
    expect(html).toMatch(/Free Standard Interviews<\/dt>\s*<dd[^>]*>\s*3\s*<\/dd>/)
    expect(html).toMatch(/Free AI Interviews<\/dt>\s*<dd[^>]*>\s*2\s*<\/dd>/)
  })

  it('renders error state when account query fails', function run() {
    mockAccountQuery({
      isError: true,
      error: new Error('Account lookup failed'),
    })

    const html = renderToString(<BillingSmart />)

    expect(html).toContain('Account lookup failed')
  })

  it('renders fallback error when query settles without data', function run() {
    mockAccountQuery({
      data: undefined,
    })

    const html = renderToString(<BillingSmart />)

    expect(html).toContain('Unable to load billing balances.')
  })

  it('passes retry callback and retrying state on error', function run() {
    const refetch = vi.fn()
    mockAccountQuery({
      isError: true,
      error: new Error('Network error'),
      refetch,
      isFetching: false,
    })

    render(<BillingSmart />)

    expect(screen.getByRole('alert')).toHaveTextContent('Network error')
    const retryButton = screen.getByRole('button', { name: /retry/i })
    expect(retryButton).toBeInTheDocument()
    expect(retryButton).not.toBeDisabled()
  })

  it('disables retry button while refetching', function run() {
    mockAccountQuery({
      isError: true,
      error: new Error('Network error'),
      refetch: vi.fn(),
      isFetching: true,
    })

    render(<BillingSmart />)

    const retryButton = screen.getByRole('button', { name: /retrying/i })
    expect(retryButton).toBeDisabled()
  })

  it('renders credit packages from the packages query', function run() {
    mockAccountQuery({ data: createAccountFixture() })

    render(<BillingSmart />)

    expect(screen.getByText('5 Credits')).toBeInTheDocument()
    expect(screen.getByText('10 Credits')).toBeInTheDocument()
  })

  it('does not block balance summary when packages are loading', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockPackageQuery({ isPending: true })

    render(<BillingSmart />)

    expect(screen.getByText('Credits')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading credit packages...')
  })

  it('surfaces package error independently of balance', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockPackageQuery({
      isError: true,
      error: new Error('Payments are unavailable'),
    })

    render(<BillingSmart />)

    expect(screen.getByText('Credits')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Payments are unavailable')
  })

  it('passes transaction history rows and total from the history query', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({
      data: { transactions: transactionsFixture(), total: 2 },
    })

    render(<BillingSmart />)

    expect(screen.getByText('$15.00')).toBeInTheDocument()
    expect(screen.getByText('150 credits')).toBeInTheDocument()
    expect(screen.getByText('Succeeded')).toBeInTheDocument()
    expect(screen.getByText('Jun 24, 2026')).toBeInTheDocument()
    expect(screen.getByText('2 total')).toBeInTheDocument()
  })

  it('shows transaction history loading without blocking the balance summary', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({ isPending: true })

    render(<BillingSmart />)

    expect(screen.getByText('Credits')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading transaction history...')
  })

  it('surfaces transaction history error with retry for history only', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    const refetchTransactions = vi.fn()
    mockTransactionHistoryQuery({
      isError: true,
      error: new Error('History is unavailable'),
      refetch: refetchTransactions,
      isFetching: false,
    })

    render(<BillingSmart />)

    expect(screen.getByText('Credits')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('History is unavailable')
    const retryButton = screen.getByRole('button', { name: /retry history/i })
    expect(retryButton).toBeInTheDocument()
    expect(retryButton).not.toBeDisabled()

    retryButton.click()
    expect(refetchTransactions).toHaveBeenCalled()
  })

  it('disables transaction history retry while refetching', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({
      isError: true,
      error: new Error('History is unavailable'),
      isFetching: true,
    })

    render(<BillingSmart />)

    const retryButton = screen.getByRole('button', { name: /retrying/i })
    expect(retryButton).toBeDisabled()
  })

  it('opens checkout for the selected pack using its catalog lookup key', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    render(<BillingSmart />)

    const firstRadio = screen.getByRole('radio', { name: /select 5 credits/i })
    fireEvent.click(firstRadio)
    fireEvent.click(screen.getByRole('button', { name: /start purchase/i }))

    expect(screen.getByTestId('billing-checkout-mock')).toBeInTheDocument()
    expect(BillingCheckoutMock.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        lookupKey: 'credits_5',
        packageName: '5 Credits',
        packageAmountLabel: '$25.00',
      }),
    )
    expect(firstRadio).toBeDisabled()
    expect(screen.queryByRole('button', { name: /start purchase/i })).not.toBeInTheDocument()
  })

  it('does not open checkout without a selected package', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    render(<BillingSmart />)

    const purchaseButton = screen.getByRole('button', { name: /start purchase/i })
    expect(purchaseButton).toBeDisabled()
    fireEvent.click(purchaseButton)

    expect(screen.queryByTestId('billing-checkout-mock')).not.toBeInTheDocument()
  })

  it('cancels checkout and unlocks package selection', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    render(<BillingSmart />)

    const firstRadio = screen.getByRole('radio', { name: /select 5 credits/i })
    fireEvent.click(firstRadio)
    fireEvent.click(screen.getByRole('button', { name: /start purchase/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancel purchase/i }))

    expect(screen.queryByTestId('billing-checkout-mock')).not.toBeInTheDocument()
    expect(firstRadio).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /start purchase/i })).toBeInTheDocument()
  })

  it('shows the return view for the session in the URL and clears the parameter once', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    const onReturnHandled = vi.fn()
    const { rerender } = render(
      <BillingSmart returnSessionId="cs_test_1" onReturnHandled={onReturnHandled} />,
    )

    expect(screen.getByTestId('billing-return-mock')).toHaveTextContent('cs_test_1')
    expect(onReturnHandled).toHaveBeenCalledTimes(1)

    rerender(<BillingSmart returnSessionId={undefined} onReturnHandled={onReturnHandled} />)
    expect(screen.getByTestId('billing-return-mock')).toHaveTextContent('cs_test_1')
    expect(onReturnHandled).toHaveBeenCalledTimes(1)
  })

  it('clears the parameter even while the account is still loading', function run() {
    mockAccountQuery({ isPending: true })
    const onReturnHandled = vi.fn()
    render(<BillingSmart returnSessionId="cs_test_1" onReturnHandled={onReturnHandled} />)
    expect(onReturnHandled).toHaveBeenCalledTimes(1)
  })

  it('does not call onReturnHandled without a returned session', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    const onReturnHandled = vi.fn()
    render(<BillingSmart onReturnHandled={onReturnHandled} />)
    expect(onReturnHandled).not.toHaveBeenCalled()
    expect(screen.queryByTestId('billing-return-mock')).not.toBeInTheDocument()
  })

  it('leaves pack selection unlocked while the return view is shown', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    render(<BillingSmart returnSessionId="cs_test_1" onReturnHandled={vi.fn()} />)
    expect(screen.getByRole('radio', { name: /select 5 credits/i })).not.toBeDisabled()
  })

  it('removes the return view when dismissed', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    render(<BillingSmart returnSessionId="cs_test_1" onReturnHandled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /dismiss return/i }))
    expect(screen.queryByTestId('billing-return-mock')).not.toBeInTheDocument()
  })

  it('replaces the return view when a new purchase starts', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    render(<BillingSmart returnSessionId="cs_test_1" onReturnHandled={vi.fn()} />)
    fireEvent.click(screen.getByRole('radio', { name: /select 5 credits/i }))
    fireEvent.click(screen.getByRole('button', { name: /start purchase/i }))
    expect(screen.queryByTestId('billing-return-mock')).not.toBeInTheDocument()
    expect(screen.getByTestId('billing-checkout-mock')).toBeInTheDocument()
  })

  it('passes transaction history data to BillingDumb on successful load', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({
      data: transactionsHistoryFixture(),
    })

    render(<BillingSmart />)

    expect(screen.getByText('$15.00')).toBeInTheDocument()
    expect(screen.getByText('150 credits')).toBeInTheDocument()
    expect(screen.getByText('Succeeded')).toBeInTheDocument()
    expect(screen.getByText('Jun 24, 2026')).toBeInTheDocument()
    expect(screen.getByText('2 total')).toBeInTheDocument()
  })

  it('shows transaction history loading indicator without hiding balance summary', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({ isPending: true })

    render(<BillingSmart />)

    expect(screen.getByText('Credits')).toBeInTheDocument()
    expect(screen.getByText('8')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading transaction history...')
  })

  it('surfaces transaction history error with retry while balance stays visible', function run() {
    const refetch = vi.fn()
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({
      isError: true,
      error: new Error('History unavailable'),
      refetch,
      isFetching: false,
    })

    render(<BillingSmart />)

    expect(screen.getByText('Credits')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('History unavailable')
    const retryButton = screen.getByRole('button', { name: /retry history/i })
    expect(retryButton).toBeInTheDocument()
    expect(retryButton).not.toBeDisabled()
  })

  it('disables transaction history retry button while refetching', function run() {
    mockAccountQuery({ data: createAccountFixture() })
    mockTransactionHistoryQuery({
      isError: true,
      error: new Error('History unavailable'),
      refetch: vi.fn(),
      isFetching: true,
    })

    render(<BillingSmart />)

    const retryButton = screen.getByRole('button', { name: /retrying/i })
    expect(retryButton).toBeDisabled()
  })
})

describe('billing-smart plans and subscribe flow', function billingSmartPlansSuite() {
  const mutate = vi.fn()

  beforeEach(function setUp() {
    mutate.mockReset()
    useAccountMock.mockReset()
    useCreditPackagesMock.mockReset()
    useTransactionHistoryMock.mockReset()
    useSubscriptionMock.mockReset()
    useCreatePortalSessionMock.mockReset()
    BillingCheckoutMock.mockReset().mockImplementation(function MockCheckout(props) {
      return (
        <div data-testid="billing-checkout-mock">
          <span>
            Checkout {props.kind} {props.lookupKey} {props.packageName} {props.packageAmountLabel}
          </span>
          <button type="button" onClick={props.onSubscriptionExists}>
            Simulate 409
          </button>
          <button type="button" onClick={props.onCancel}>
            Cancel purchase
          </button>
        </div>
      )
    })
    mockAccountQuery({ data: createAccountFixture() })
    mockPackageQuery({ data: { packages: packagesFixture() } })
    mockTransactionHistoryQuery({ data: { transactions: [], total: 0 } })
    mockSubscriptionQuery({ data: { subscription: null } })
    mockPlansQuery({ data: { plans: plansFixture() } })
    mockPortalMutation({ mutate })
  })

  it('shows both plan cards with price per credit to a user without a subscription', function run() {
    render(<BillingSmart />)

    const practice = screen.getByRole('group', { name: 'Practice' })
    expect(practice).toHaveTextContent('4 credits per month')
    expect(practice).toHaveTextContent('$15.00 per month')
    expect(practice).toHaveTextContent('$3.75 per credit')
    expect(screen.getByRole('group', { name: 'Intensive' })).toHaveTextContent('$3.33 per credit')
  })

  it('shows no plan cards to a user with a live subscription', function run() {
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })

    render(<BillingSmart />)

    expect(screen.queryByRole('group', { name: 'Practice' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Subscribe to / })).not.toBeInTheDocument()
  })

  it('shows no plan cards while the subscription state is unknown', function run() {
    mockSubscriptionQuery({ isPending: true })

    render(<BillingSmart />)

    expect(screen.queryByRole('button', { name: /^Subscribe to / })).not.toBeInTheDocument()
  })

  it('opens the embedded checkout with the plan lookup key on Subscribe', function run() {
    render(<BillingSmart />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Intensive' }),
    )

    expect(screen.getByTestId('billing-checkout-mock')).toHaveTextContent(
      'Checkout plan mako_plan_intensive_monthly Intensive $39.99 per month',
    )
  })

  it('allows one checkout at a time: a plan checkout locks Subscribe and pack purchase', function run() {
    render(<BillingSmart />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Practice' }),
    )

    expect(screen.getAllByTestId('billing-checkout-mock')).toHaveLength(1)
    for (const button of screen.getAllByRole('button', { name: /^Subscribe to / })) {
      expect(button).toBeDisabled()
    }
    expect(screen.queryByRole('button', { name: 'Start purchase' })).not.toBeInTheDocument()
  })

  it('allows one checkout at a time: a pack checkout locks Subscribe', function run() {
    render(<BillingSmart />)

    fireEvent.click(screen.getByRole('radio', { name: /select 5 credits/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Start purchase' }))

    expect(screen.getAllByTestId('billing-checkout-mock')).toHaveLength(1)
    expect(screen.getByTestId('billing-checkout-mock')).toHaveTextContent('Checkout pack credits_5')
    for (const button of screen.getAllByRole('button', { name: /^Subscribe to / })) {
      expect(button).toBeDisabled()
    }
  })

  it('re-enables Subscribe after the plan checkout is cancelled', function run() {
    render(<BillingSmart />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Practice' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel purchase' }))

    expect(screen.queryByTestId('billing-checkout-mock')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Subscribe to / })[0]).toBeEnabled()
  })

  it('shows "You already have a plan." with the Manage button when checkout reports a 409', function run() {
    render(<BillingSmart />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Practice' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Simulate 409' }))

    expect(screen.queryByTestId('billing-checkout-mock')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('You already have a plan.')

    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('refetches the subscription after a 409 so the current-plan card can replace the cards', function run() {
    const refetch = vi.fn()
    mockSubscriptionQuery({ data: { subscription: null }, refetch })
    render(<BillingSmart />)

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe to Practice' }))
    expect(refetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Simulate 409' }))

    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('opens the portal from the 409 notice through the same https-guarded handler', function run() {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    mutate.mockImplementation(function mutateImpl(_v: unknown, options?: { onSuccess?: (d: { url: string }) => void }) {
      options?.onSuccess?.({ url: 'http://evil.example/portal' })
    })
    render(<BillingSmart />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Practice' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Simulate 409' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))

    expect(assign).not.toHaveBeenCalled()
    expect(screen.getByText(/could not open subscription management/)).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('clears the 409 notice when the user starts another subscribe', function run() {
    render(<BillingSmart />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Practice' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Simulate 409' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe to Practice' }),
    )

    expect(screen.queryByText('You already have a plan.')).not.toBeInTheDocument()
  })

  it('names a scheduled plan change from the plans data', function run() {
    mockSubscriptionQuery({
      data: {
        subscription: subscriptionFixture({ scheduled_lookup_key: 'mako_plan_practice_monthly' }),
      },
    })

    render(<BillingSmart />)

    expect(screen.getByText('Changes to Practice on Dec 15, 2026')).toBeInTheDocument()
  })

  it('shows the plans error with a retry', function run() {
    const refetch = vi.fn()
    mockPlansQuery({ isError: true, error: new Error('Unable to load plans.'), refetch })

    render(<BillingSmart />)

    fireEvent.click(screen.getByRole('button', { name: 'Retry plans' }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})

describe('billing-smart subscription wiring', function billingSmartSubscriptionSuite() {
  const assignMock = vi.fn()

  beforeEach(function setUp() {
    assignMock.mockReset()
    vi.stubGlobal('location', { ...window.location, assign: assignMock })
    useAccountMock.mockReset()
    useCreditPackagesMock.mockReset()
    useTransactionHistoryMock.mockReset()
    useSubscriptionMock.mockReset()
    useCreatePortalSessionMock.mockReset()
    mockAccountQuery({ data: createAccountFixture() })
    mockPackageQuery({ data: { packages: packagesFixture() } })
    mockTransactionHistoryQuery({ data: { transactions: [], total: 0 } })
    mockPortalMutation({})
  })

  afterEach(function tearDown() {
    vi.unstubAllGlobals()
  })

  it('shows the current-plan card for a subscriber', function run() {
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })

    render(<BillingSmart />)

    const card = screen.getByRole('region', { name: 'Current plan' })
    expect(card).toHaveTextContent('Intensive')
    expect(card).toHaveTextContent('12 credits per month')
  })

  it('shows no card for a non-subscriber', function run() {
    mockSubscriptionQuery({ data: { subscription: null } })

    render(<BillingSmart />)

    expect(screen.queryByRole('region', { name: 'Current plan' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Manage subscription' })).not.toBeInTheDocument()
  })

  it('shows a loading status while the subscription loads', function run() {
    mockSubscriptionQuery({ isPending: true })

    render(<BillingSmart />)

    expect(screen.getByRole('status', { name: 'Loading your plan' })).toBeInTheDocument()
  })

  it('shows the subscription error and retries it', function run() {
    const refetch = vi.fn()
    mockSubscriptionQuery({
      isError: true,
      error: new Error('Unable to load your subscription.'),
      refetch,
    })

    render(<BillingSmart />)

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load your subscription.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry plan' }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('sends the user to the portal URL after a successful Manage click', function run() {
    const mutate = vi.fn(function mutateImpl(_variables: unknown, options?: { onSuccess?: (data: { url: string }) => void }) {
      options?.onSuccess?.({ url: 'https://billing.stripe.com/p/session/abc' })
    })
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })
    mockPortalMutation({ mutate })

    render(<BillingSmart />)
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))

    expect(mutate).toHaveBeenCalledTimes(1)
    expect(assignMock).toHaveBeenCalledWith('https://billing.stripe.com/p/session/abc')
  })

  it('refuses a non-https portal URL and shows the generic error', function run() {
    const mutate = vi.fn(function mutateImpl(_variables: unknown, options?: { onSuccess?: (data: { url: string }) => void }) {
      options?.onSuccess?.({ url: 'javascript:alert(1)' })
    })
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })
    mockPortalMutation({ mutate })

    render(<BillingSmart />)
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))

    expect(assignMock).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'We could not open subscription management. Try again in a moment.',
    )
  })

  it('does not redirect before the portal session resolves', function run() {
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })
    mockPortalMutation({ mutate: vi.fn() })

    render(<BillingSmart />)
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))

    expect(assignMock).not.toHaveBeenCalled()
  })

  it('disables the button while the portal request is pending', function run() {
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })
    mockPortalMutation({ isPending: true })

    render(<BillingSmart />)

    expect(screen.getByRole('button', { name: 'Opening...' })).toBeDisabled()
  })

  it('explains a 409 as a missing billing account', function run() {
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })
    mockPortalMutation({ error: new ApiError('No customer.', 409) })

    render(<BillingSmart />)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'We could not find a billing account for you yet. Contact support if this keeps happening.',
    )
    expect(screen.getByRole('button', { name: 'Manage subscription' })).toBeEnabled()
  })

  it('shows a friendly retry message for a 500', function run() {
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })
    mockPortalMutation({ error: new ApiError('Internal error', 500) })

    render(<BillingSmart />)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'We could not open subscription management. Try again in a moment.',
    )
    expect(screen.getByRole('button', { name: 'Manage subscription' })).toBeEnabled()
  })

  it('refetches the account on return when a cached copy is already shown', function run() {
    const refetch = vi.fn()
    mockAccountQuery({ data: createAccountFixture(), refetch, isFetching: false })
    mockSubscriptionQuery({ data: { subscription: subscriptionFixture() } })

    render(<BillingSmart />)

    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('does not refetch the account twice while it is already loading', function run() {
    const refetch = vi.fn()
    mockAccountQuery({ isPending: true, refetch })

    render(<BillingSmart />)

    expect(refetch).not.toHaveBeenCalled()
  })
})

function mockPlansQuery(overrides: Record<string, unknown>) {
  usePlansMock.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    ...overrides,
  })
}

function plansFixture() {
  return [
    {
      lookup_key: 'mako_plan_practice_monthly',
      display_name: 'Practice',
      amount_cents: 1500,
      credits_per_period: 4,
      interval: 'month',
    },
    {
      lookup_key: 'mako_plan_intensive_monthly',
      display_name: 'Intensive',
      amount_cents: 3999,
      credits_per_period: 12,
      interval: 'month',
    },
  ]
}

function mockSubscriptionQuery(overrides: Record<string, unknown>) {
  useSubscriptionMock.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    ...overrides,
  })
}

function mockPortalMutation(overrides: Record<string, unknown>) {
  useCreatePortalSessionMock.mockReturnValue({
    mutate: vi.fn(),
    isPending: false,
    error: null,
    ...overrides,
  })
}

function subscriptionFixture(overrides: Record<string, unknown> = {}) {
  return {
    lookup_key: 'mako_plan_intensive_monthly',
    display_name: 'Intensive',
    status: 'active',
    current_period_end: '2026-12-15T00:00:00.000Z',
    cancel_at_period_end: false,
    scheduled_lookup_key: null,
    credits_per_period: 12,
    ...overrides,
  }
}

function mockAccountQuery(overrides: Record<string, unknown>) {
  useAccountMock.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    ...overrides,
  })
}

function mockPackageQuery(overrides: Record<string, unknown>) {
  useCreditPackagesMock.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    ...overrides,
  })
}

function mockTransactionHistoryQuery(overrides: Record<string, unknown>) {
  useTransactionHistoryMock.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    ...overrides,
  })
}

function createAccountFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'demo@mako.dev',
    displayName: 'Demo Candidate',
    credits: 8,
    freeStandardInterviews: 1,
    freeAiInterviews: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function packagesFixture() {
  return [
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
  ]
}

function transactionsFixture() {
  return [
    {
      id: '33333333-3333-4333-8333-333333333333',
      amount: 1500,
      credits_granted: 150,
      status: 'succeeded',
      created_at: '2026-06-24T12:00:00.000Z',
    },
    {
      id: '11111111-1111-4111-8111-111111111111',
      amount: 1000,
      credits_granted: 100,
      status: 'pending',
      created_at: '2026-06-22T12:00:00.000Z',
    },
  ]
}

function transactionsHistoryFixture() {
  return {
    transactions: transactionsFixture(),
    total: 2,
  }
}
