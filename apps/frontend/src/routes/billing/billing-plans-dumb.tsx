import type { SubscriptionPlan } from '@mako/shared'
import { formatCentsToUsd } from '#/lib/format-currency'

export type BillingPlansDumbProps = {
  plans?: SubscriptionPlan[]
  plansLoading?: boolean
  plansError?: string
  isRetryingPlans?: boolean
  onRetryPlans?: () => void
  onSubscribe: (lookupKey: string) => void
  /** True while a pack or plan checkout is open, so only one runs at a time. */
  subscribeDisabled?: boolean
  /** The checkout call answered 409: the learner already has a plan. */
  subscriptionExists?: boolean
  onManageSubscription?: () => void
  isManagingSubscription?: boolean
  manageSubscriptionError?: string
}

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-md border border-emerald-500 bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50'

export function BillingPlansDumb(props: BillingPlansDumbProps) {
  return (
    <section
      aria-labelledby="plans-heading"
      className="rounded-xl border border-slate-800 bg-slate-900/50 p-6"
    >
      <h2 id="plans-heading" className="text-lg font-semibold text-white">
        Plans
      </h2>

      {props.subscriptionExists && <ExistingPlanNotice {...props} />}
      {renderPlansContent(props)}
    </section>
  )
}

function ExistingPlanNotice(props: BillingPlansDumbProps) {
  return (
    <div className="mt-4 rounded-md border border-amber-700 bg-amber-950/40 p-3 text-sm text-amber-200">
      <p role="alert">You already have a plan.</p>
      {props.manageSubscriptionError && (
        <p className="mt-2 text-red-200">{props.manageSubscriptionError}</p>
      )}
      {props.onManageSubscription && (
        <button
          className={`mt-3 ${primaryButtonClass}`}
          disabled={props.isManagingSubscription}
          onClick={props.onManageSubscription}
          type="button"
        >
          {props.isManagingSubscription ? 'Opening...' : 'Manage subscription'}
        </button>
      )}
    </div>
  )
}

function renderPlansContent(props: BillingPlansDumbProps) {
  if (props.plansLoading) {
    return (
      <div className="mt-4">
        <p aria-live="polite" className="sr-only" role="status">
          Loading plans...
        </p>
        <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2">
          <div className="h-36 animate-pulse rounded-lg bg-slate-800/60 motion-reduce:animate-none" />
          <div className="h-36 animate-pulse rounded-lg bg-slate-800/60 motion-reduce:animate-none" />
        </div>
      </div>
    )
  }

  if (props.plansError) {
    return (
      <div className="mt-2 rounded-md border border-red-900 bg-red-950/40 p-3 text-sm text-red-200">
        <p role="alert">{props.plansError}</p>
        {props.onRetryPlans && (
          <button
            className="mt-3 inline-flex rounded-md border border-red-400 px-3 py-1.5 text-sm font-medium text-red-200 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={props.isRetryingPlans}
            onClick={props.onRetryPlans}
            type="button"
          >
            {props.isRetryingPlans ? 'Retrying...' : 'Retry plans'}
          </button>
        )}
      </div>
    )
  }

  const plans = props.plans ?? []

  if (plans.length === 0) {
    return (
      <p className="mt-2 rounded-md border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm text-slate-300">
        No plans are available right now.
      </p>
    )
  }

  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {plans.map(function renderPlan(plan) {
        return (
          <div
            aria-label={plan.display_name}
            className="flex flex-col gap-1 rounded-lg border border-slate-800 bg-slate-950/80 p-4"
            key={plan.lookup_key}
            role="group"
          >
            <p className="text-balance font-medium text-white">{plan.display_name}</p>
            <p className="text-sm text-slate-300 tabular-nums">
              {plan.credits_per_period} credits per month
            </p>
            <p className="text-sm font-semibold text-emerald-300 tabular-nums">
              {formatCentsToUsd(plan.amount_cents)} per month
            </p>
            <p className="text-sm text-slate-300 tabular-nums">
              {formatCentsToUsd(plan.amount_cents / plan.credits_per_period)} per credit
            </p>
            <button
              className={`mt-3 w-fit ${primaryButtonClass}`}
              aria-label={`Subscribe to ${plan.display_name}`}
              disabled={props.subscribeDisabled}
              onClick={function handleSubscribe() {
                props.onSubscribe(plan.lookup_key)
              }}
              type="button"
            >
              Subscribe
            </button>
          </div>
        )
      })}
    </div>
  )
}
