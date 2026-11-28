import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SubscriptionPlan } from '@mako/shared'
import { BillingPlansDumb, type BillingPlansDumbProps } from './billing-plans-dumb'

const plans: SubscriptionPlan[] = [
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

function renderPlansDumb(props: Partial<BillingPlansDumbProps> = {}) {
  const onSubscribe = vi.fn()
  render(<BillingPlansDumb plans={plans} onSubscribe={onSubscribe} {...props} />)
  return { onSubscribe }
}

describe('BillingPlansDumb', function plansDumbSuite() {
  it('shows credits per month, monthly price and price per credit for every plan', function run() {
    renderPlansDumb()

    const practice = screen.getByRole('group', { name: 'Practice' })
    expect(within(practice).getByText('4 credits per month')).toBeInTheDocument()
    expect(within(practice).getByText('$15.00 per month')).toBeInTheDocument()
    expect(within(practice).getByText('$3.75 per credit')).toBeInTheDocument()

    const intensive = screen.getByRole('group', { name: 'Intensive' })
    expect(within(intensive).getByText('12 credits per month')).toBeInTheDocument()
    expect(within(intensive).getByText('$39.99 per month')).toBeInTheDocument()
    expect(within(intensive).getByText('$3.33 per credit')).toBeInTheDocument()
  })

  it('calls onSubscribe with the plan lookup key of the clicked card', function run() {
    const { onSubscribe } = renderPlansDumb()

    fireEvent.click(
      within(screen.getByRole('group', { name: 'Intensive' })).getByRole('button', {
        name: 'Subscribe',
      }),
    )

    expect(onSubscribe).toHaveBeenCalledWith('mako_plan_intensive_monthly')
  })

  it('disables every Subscribe button while a checkout is open', function run() {
    const { onSubscribe } = renderPlansDumb({ subscribeDisabled: true })

    for (const button of screen.getAllByRole('button', { name: 'Subscribe' })) {
      expect(button).toBeDisabled()
    }
    expect(onSubscribe).not.toHaveBeenCalled()
  })

  it('shows a loading status while plans load', function run() {
    renderPlansDumb({ plans: undefined, plansLoading: true })

    expect(screen.getByRole('status')).toHaveTextContent('Loading plans...')
  })

  it('shows the plans error with a retry', function run() {
    const onRetryPlans = vi.fn()
    renderPlansDumb({ plans: undefined, plansError: 'Unable to load plans.', onRetryPlans })

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load plans.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry plans' }))
    expect(onRetryPlans).toHaveBeenCalledTimes(1)
  })

  it('shows an empty state when no plans are available', function run() {
    renderPlansDumb({ plans: [] })

    expect(screen.getByText('No plans are available right now.')).toBeInTheDocument()
  })

  it('shows the already-subscribed message with a working Manage subscription button', function run() {
    const onManageSubscription = vi.fn()
    renderPlansDumb({ subscriptionExists: true, onManageSubscription })

    expect(screen.getByRole('alert')).toHaveTextContent('You already have a plan.')
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))
    expect(onManageSubscription).toHaveBeenCalledTimes(1)
  })

  it('shows no already-subscribed message by default', function run() {
    renderPlansDumb()

    expect(screen.queryByText('You already have a plan.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Manage subscription' })).not.toBeInTheDocument()
  })

  it('disables Manage subscription while the portal opens and shows its error', function run() {
    renderPlansDumb({
      subscriptionExists: true,
      onManageSubscription: vi.fn(),
      isManagingSubscription: true,
      manageSubscriptionError: 'We could not open subscription management. Try again in a moment.',
    })

    expect(screen.getByRole('button', { name: 'Opening...' })).toBeDisabled()
    expect(screen.getByText(/could not open subscription management/)).toBeInTheDocument()
  })
})
