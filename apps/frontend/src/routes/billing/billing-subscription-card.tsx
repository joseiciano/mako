import type { SubscriptionPlan, SubscriptionState } from '@mako/shared'
import { formatDateUtc } from '#/lib/format-date'
import {
  findPlanName,
  formatSubscriptionStatus,
} from './billing-subscription-labels'

export type BillingSubscriptionCardProps = {
  subscription: SubscriptionState
  /** Plan list used to name the scheduled plan; the label stays neutral until it loads. */
  plans?: SubscriptionPlan[]
  onManage: () => void
  isManaging: boolean
  manageError?: string
}

export function BillingSubscriptionCard(props: BillingSubscriptionCardProps) {
  const { subscription } = props
  const periodEnd = formatDateUtc(subscription.current_period_end)

  return (
    <section
      aria-labelledby="current-plan-heading"
      className="rounded-xl border border-slate-800 bg-slate-900/50 p-6"
    >
      <h2 id="current-plan-heading" className="text-lg font-semibold text-white">
        Current plan
      </h2>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-2xl font-semibold text-white">{subscription.display_name}</p>
        <p className="rounded-md border border-slate-700 px-2 py-0.5 text-sm text-slate-200">
          {formatSubscriptionStatus(subscription.status)}
        </p>
      </div>
      <p className="mt-1 text-sm text-slate-300">
        {subscription.credits_per_period} credits per month
      </p>

      {subscription.status === 'past_due' && (
        <p
          className="mt-4 rounded-md border border-amber-700 bg-amber-950/40 p-3 text-sm text-amber-200"
          role="alert"
        >
          Your last payment failed. Update your card to keep your plan.
        </p>
      )}

      <div className="mt-4 flex flex-col gap-1 text-sm text-slate-300">
        {subscription.cancel_at_period_end ? (
          <p>Cancels on {periodEnd}</p>
        ) : (
          <p>Renews on {periodEnd}</p>
        )}
        {subscription.scheduled_lookup_key && (
          <p>
            Changes to {findPlanName(props.plans, subscription.scheduled_lookup_key)} on {periodEnd}
          </p>
        )}
      </div>

      {props.manageError && (
        <p
          className="mt-4 rounded-md border border-red-900 bg-red-950/40 p-3 text-sm text-red-200"
          role="alert"
        >
          {props.manageError}
        </p>
      )}

      <button
        className="mt-4 inline-flex items-center justify-center rounded-md border border-emerald-500 bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={props.isManaging}
        onClick={props.onManage}
        type="button"
      >
        {props.isManaging ? 'Opening...' : 'Manage subscription'}
      </button>
    </section>
  )
}
