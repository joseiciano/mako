import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SubscriptionPlan, SubscriptionState } from '@mako/shared'
import {
  BillingSubscriptionCard,
  type BillingSubscriptionCardProps,
} from './billing-subscription-card'

function createSubscription(overrides: Partial<SubscriptionState> = {}): SubscriptionState {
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

function plan(lookupKey: string, displayName: string): SubscriptionPlan {
  return {
    lookup_key: lookupKey,
    display_name: displayName,
    amount_cents: 1500,
    credits_per_period: 4,
    interval: 'month',
  }
}

function renderCard(
  subscription: SubscriptionState,
  props: Partial<BillingSubscriptionCardProps> = {},
) {
  const onManage = vi.fn()
  render(
    <BillingSubscriptionCard
      isManaging={false}
      onManage={onManage}
      subscription={subscription}
      {...props}
    />,
  )
  return { onManage }
}

describe('BillingSubscriptionCard', function cardSuite() {
  it('shows plan name, credits per month, status and renewal date for an active plan', function run() {
    renderCard(createSubscription())

    const region = screen.getByRole('region', { name: 'Current plan' })
    expect(within(region).getByText('Intensive')).toBeTruthy()
    expect(within(region).getByText('12 credits per month')).toBeTruthy()
    expect(within(region).getByText('Active')).toBeTruthy()
    expect(within(region).getByText('Renews on Dec 15, 2026')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/Cancels on/)).toBeNull()
    expect(screen.queryByText(/Changes to/)).toBeNull()
  })

  it('warns when the last payment failed', function run() {
    renderCard(createSubscription({ status: 'past_due' }))

    expect(screen.getByText('Past due')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(
      'Your last payment failed. Update your card to keep your plan.',
    )
  })

  it('shows the cancel date instead of a renewal when the plan cancels at period end', function run() {
    renderCard(createSubscription({ cancel_at_period_end: true }))

    expect(screen.getByText('Cancels on Dec 15, 2026')).toBeTruthy()
    expect(screen.queryByText(/Renews on/)).toBeNull()
  })

  it('shows the scheduled plan change with its date', function run() {
    renderCard(createSubscription({ scheduled_lookup_key: 'mako_plan_practice_monthly' }), {
      plans: [plan('mako_plan_practice_monthly', 'Starter Pack Plan')],
    })

    expect(screen.getByText('Changes to Starter Pack Plan on Dec 15, 2026')).toBeTruthy()
  })

  it('does not guess the scheduled plan name from its key', function run() {
    renderCard(createSubscription({ scheduled_lookup_key: 'mako_plan_practice_monthly' }), {
      plans: [plan('mako_plan_intensive_monthly', 'Intensive')],
    })

    expect(screen.getByText('Changes to another plan on Dec 15, 2026')).toBeTruthy()
  })

  it('uses the neutral label while the plans are not loaded', function run() {
    renderCard(createSubscription({ scheduled_lookup_key: 'mako_plan_practice_monthly' }))

    expect(screen.getByText('Changes to another plan on Dec 15, 2026')).toBeTruthy()
  })

  it('falls back to a neutral label for an unknown scheduled plan key', function run() {
    renderCard(createSubscription({ scheduled_lookup_key: 'weird-key' }))

    expect(screen.getByText('Changes to another plan on Dec 15, 2026')).toBeTruthy()
  })

  it('renders an unknown status as a neutral label without crashing', function run() {
    renderCard(createSubscription({ status: 'paused' }))

    expect(screen.getByText('Paused')).toBeTruthy()
  })

  it('calls onManage when Manage subscription is clicked', function run() {
    const { onManage } = renderCard(createSubscription())

    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }))

    expect(onManage).toHaveBeenCalledTimes(1)
  })

  it('disables the button and says so while the portal request is pending', function run() {
    renderCard(createSubscription(), { isManaging: true })

    const button = screen.getByRole('button', { name: 'Opening...' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the error message and keeps the button usable', function run() {
    renderCard(createSubscription(), { manageError: 'Something went wrong.' })

    expect(screen.getByRole('alert').textContent).toBe('Something went wrong.')
    const button = screen.getByRole('button', { name: 'Manage subscription' })
    expect((button as HTMLButtonElement).disabled).toBe(false)
  })
})
