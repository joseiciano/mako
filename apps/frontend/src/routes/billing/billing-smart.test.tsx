import { fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BillingSmart } from './billing-smart'

const {
  useAccountMock,
  useCreditPackagesMock,
  useTransactionHistoryMock,
  BillingCheckoutMock,
  BillingCheckoutReturnMock,
} = vi.hoisted(function createMocks() {
  return {
    useAccountMock: vi.fn(),
    useCreditPackagesMock: vi.fn(),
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
