import type { SubscriptionPlan, SubscriptionState } from '@mako/shared'
import type { ReactNode } from 'react'
import { BillingSubscriptionCard } from './billing-subscription-card'

export type BillingSubscriptionSectionProps = {
  /** `undefined` while unknown, `null` for a user with no subscription. */
  subscription?: SubscriptionState | null
  /** Plan list, used to name a scheduled plan change. */
  plans?: SubscriptionPlan[]
  subscriptionLoading?: boolean
  subscriptionError?: string
  isRetryingSubscription?: boolean
  onRetrySubscription?: () => void
  onManageSubscription?: () => void
  isManagingSubscription?: boolean
  manageSubscriptionError?: string
  /** Slot for the plan cards a non-subscriber picks from. */
  renderPlans?: () => ReactNode
}

export function BillingSubscriptionSection(props: BillingSubscriptionSectionProps) {
  if (props.subscriptionLoading) {
    return (
      <p
        aria-label="Loading your plan"
        aria-live="polite"
        className="rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-3 text-sm text-slate-300"
        role="status"
      >
        Loading your plan...
      </p>
    )
  }

  if (props.subscriptionError) {
    return (
      <section className="rounded-xl border border-red-900 bg-red-950/40 p-4 text-sm text-red-200">
        <p role="alert">{props.subscriptionError}</p>
        {props.onRetrySubscription && (
          <button
            className="mt-3 inline-flex rounded-md border border-red-400 px-3 py-1.5 text-sm font-medium text-red-200 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={props.isRetryingSubscription}
            onClick={props.onRetrySubscription}
            type="button"
          >
            {props.isRetryingSubscription ? 'Retrying...' : 'Retry plan'}
          </button>
        )}
      </section>
    )
  }

  if (props.subscription) {
    return (
      <BillingSubscriptionCard
        isManaging={props.isManagingSubscription ?? false}
        manageError={props.manageSubscriptionError}
        onManage={props.onManageSubscription ?? noop}
        plans={props.plans}
        subscription={props.subscription}
      />
    )
  }

  if (props.subscription === null && props.renderPlans) {
    return props.renderPlans()
  }

  return null
}

function noop() {}
