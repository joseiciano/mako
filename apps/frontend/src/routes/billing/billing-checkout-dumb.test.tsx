import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BillingCheckoutDumb } from './billing-checkout-dumb'

const baseProps = {
  packageName: '5 Credits',
  packageAmountLabel: '$25.00',
  onCancel: vi.fn(),
  onRetry: vi.fn(),
  onRefreshBalance: vi.fn(),
  renderForm: () => <div data-testid="checkout-form">Checkout form</div>,
}

describe('billing-checkout-dumb presentation', function billingCheckoutDumbSuite() {
  it('renders nothing for idle without a notice', function run() {
    const { container } = render(<BillingCheckoutDumb status="idle" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders an idle notice as a status message', function run() {
    render(
      <BillingCheckoutDumb status="idle" message="Your earlier checkout was not completed." />,
    )
    expect(screen.getByRole('status')).toHaveTextContent(/earlier checkout was not completed/i)
  })

  it('renders the setup error as an alert with a cancel control', async function run() {
    const onCancel = vi.fn()
    render(
      <BillingCheckoutDumb status="setup-error" message="Checkout unavailable" onCancel={onCancel} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Checkout unavailable')
    await userEvent.click(screen.getByRole('button', { name: /cancel purchase/i }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('shows a busy loading-session state with the package summary', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="loading-session" />)
    expect(screen.getByRole('status')).toHaveTextContent(/preparing secure checkout/i)
    expect(screen.getByText('5 Credits')).toBeInTheDocument()
    expect(screen.getByText('$25.00')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /complete your purchase/i })).toHaveAttribute(
      'aria-busy',
      'true',
    )
  })

  it('shows a form-shaped skeleton while the session is being created', function run() {
    render(<BillingCheckoutDumb status="loading-session" packageName="5 Credits" />)
    expect(screen.getByTestId('checkout-skeleton')).toBeInTheDocument()
    render(<BillingCheckoutDumb {...baseProps} status="loading-session" />)
    expect(screen.getAllByTestId('checkout-skeleton')).toHaveLength(1)
  })

  it('renders only the form in ready state, with no status or alert', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="ready" />)
    expect(screen.getByTestId('checkout-form')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the form mounted while confirming, announces it and disables cancel', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="confirming" />)
    expect(screen.getByTestId('checkout-form')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/confirming your payment/i)
    expect(screen.getByRole('button', { name: /cancel purchase/i })).toBeDisabled()
  })

  it('shows the failure message with a retry that keeps the form visible', async function run() {
    const onRetry = vi.fn()
    render(
      <BillingCheckoutDumb {...baseProps} status="failed" message="Your card was declined." onRetry={onRetry} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Your card was declined.')
    expect(screen.getByTestId('checkout-form')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('falls back to a generic failure message', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="failed" />)
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't process your payment/i)
  })

  it('shows the expired state with a start-over action and no form', async function run() {
    const onRetry = vi.fn()
    render(<BillingCheckoutDumb {...baseProps} status="expired" onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/expired/i)
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /start over/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('shows payment received while polling and unmounts the form', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="pending-fulfillment" fulfillment="polling" />)
    expect(screen.getByRole('status')).toHaveTextContent(/payment received, credits on the way/i)
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument()
  })

  it('shows the new balance once fulfillment lands', function run() {
    render(
      <BillingCheckoutDumb {...baseProps} status="pending-fulfillment" fulfillment="updated" credits={15} />,
    )
    expect(screen.getByRole('status')).toHaveTextContent(/your balance is 15 credits/i)
  })

  it('shows the refresh-later message after the polling timeout', async function run() {
    const onRefreshBalance = vi.fn()
    render(
      <BillingCheckoutDumb
        {...baseProps}
        status="pending-fulfillment"
        fulfillment="timed-out"
        onRefreshBalance={onRefreshBalance}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent(/credits are on the way; refresh later/i)
    await userEvent.click(screen.getByRole('button', { name: /check balance now/i }))
    expect(onRefreshBalance).toHaveBeenCalledTimes(1)
  })

  it('moves focus to the status region when entering a terminal status', function run() {
    const { rerender } = render(<BillingCheckoutDumb {...baseProps} status="confirming" />)
    rerender(<BillingCheckoutDumb {...baseProps} status="pending-fulfillment" fulfillment="polling" />)
    expect(screen.getByTestId('checkout-status-region')).toHaveFocus()
  })

  it('offers Done instead of Cancel once the payment is received', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="pending-fulfillment" fulfillment="polling" />)
    expect(screen.getByRole('button', { name: /^done$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /cancel purchase/i })).not.toBeInTheDocument()
  })

  it('shows a processing message for a delayed payment, without the on-the-way or refresh-later text', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="pending-fulfillment" fulfillment="processing" />)
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent('Your payment is processing. Credits are added once it settles.')
    expect(region).not.toHaveTextContent(/on the way/i)
    expect(region).not.toHaveTextContent(/refresh later/i)
  })

  it('shows credits added without a balance when none is known yet', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="pending-fulfillment" fulfillment="updated" />)
    expect(screen.getByRole('status')).toHaveTextContent(/^Credits added\.$/)
  })

  it('labels the return-view button Dismiss when the dismissLabel is set', function run() {
    render(<BillingCheckoutDumb {...baseProps} status="failed" cancelLabel="Dismiss" />)
    expect(screen.getByRole('button', { name: /^dismiss$/i })).toBeInTheDocument()
  })

  describe('for a plan', function planSuite() {
    const planProps = { ...baseProps, kind: 'plan' as const, status: 'pending-fulfillment' as const }

    it('says the plan is being set up while polling', function run() {
      render(<BillingCheckoutDumb {...planProps} fulfillment="polling" />)
      expect(screen.getByRole('status')).toHaveTextContent(/payment received\. setting up your plan/i)
      expect(screen.getByRole('status')).not.toHaveTextContent(/credits on the way/i)
    })

    it('shows Subscribed with the credits the plan adds once it lands', function run() {
      render(
        <BillingCheckoutDumb {...planProps} fulfillment="updated" credits={29} subscribedCredits={4} />,
      )
      expect(screen.getByRole('status')).toHaveTextContent(/^Subscribed\. 4 credits added\.$/)
    })

    it('shows the set-up message with a check-again control after the timeout', async function run() {
      const onRefreshBalance = vi.fn()
      render(
        <BillingCheckoutDumb {...planProps} fulfillment="timed-out" onRefreshBalance={onRefreshBalance} />,
      )
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your plan is being set up. Refresh in a minute.',
      )
      await userEvent.click(screen.getByRole('button', { name: /check again/i }))
      expect(onRefreshBalance).toHaveBeenCalledTimes(1)
    })
  })
})
