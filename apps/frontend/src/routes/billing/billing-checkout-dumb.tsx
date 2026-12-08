import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import type { FulfillmentPhase } from '#/hooks/use-fulfillment-polling'
import type { CheckoutStatus } from './billing-checkout-state'

export type BillingCheckoutDumbProps = {
  status: CheckoutStatus | 'setup-error'
  packageName?: string
  packageAmountLabel?: string
  /** Failure text for `failed`, loading text for `loading-session`, a notice for `idle`, or the `setup-error` text. */
  message?: string
  onCancel?: () => void
  /** `failed`: reveal the form again. `expired`: start a new purchase. */
  onRetry?: () => void
  onRefreshBalance?: () => void
  /** Renders the Stripe checkout form. Mounted outside the status switch. */
  renderForm?: () => ReactNode
  /** Where fulfillment stands, for `pending-fulfillment`. */
  fulfillment?: FulfillmentView
  /** Replaces the default "Cancel purchase" label on the header control. */
  cancelLabel?: string
  /** Balance once fulfillment landed. */
  credits?: number
  /** Plan purchases use the subscribed wording instead of the credit-pack wording. */
  kind?: 'pack' | 'plan'
  /** Credits the new plan added (its credits per month); plans only. */
  subscribedCredits?: number
}

/** Polling phases, plus a delayed payment method that has not settled yet. */
export type FulfillmentView = FulfillmentPhase | 'processing'

type ViewStatus = BillingCheckoutDumbProps['status']

/** Statuses whose status region should receive programmatic focus on entry. */
const FOCUSABLE_STATUSES: ReadonlySet<ViewStatus> = new Set([
  'failed',
  'expired',
  'pending-fulfillment',
])

const SHOWS_FORM: ReadonlySet<ViewStatus> = new Set([
  'loading-session',
  'ready',
  'confirming',
  'failed',
])

const cancelButtonClass =
  'rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50'

export function BillingCheckoutDumb(props: BillingCheckoutDumbProps) {
  const statusRegionRef = useRef<HTMLDivElement | null>(null)
  const previousStatusRef = useRef<ViewStatus | null>(null)

  // Focus moves to the status region only when a status is entered, never on
  // first render, so the checkout appearing does not steal focus.
  useEffect(
    function focusStatusRegionOnEntry() {
      const previous = previousStatusRef.current
      previousStatusRef.current = props.status
      if (
        FOCUSABLE_STATUSES.has(props.status) &&
        previous !== null &&
        previous !== props.status
      ) {
        statusRegionRef.current?.focus()
      }
    },
    [props.status],
  )

  if (props.status === 'idle') {
    return props.message ? (
      <p
        className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-sm text-slate-300"
        role="status"
      >
        {props.message}
      </p>
    ) : null
  }

  if (props.status === 'setup-error') {
    return (
      <section
        aria-labelledby="checkout-heading"
        className="rounded-xl border border-slate-800 bg-slate-900/50 p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="checkout-heading" className="text-lg font-semibold text-white">
            Checkout
          </h2>
          {props.onCancel && (
            <button className={cancelButtonClass} onClick={props.onCancel} type="button">
              Cancel purchase
            </button>
          )}
        </div>
        <p className="mt-3 text-sm text-red-300" role="alert">
          {props.message ?? 'Payment checkout is temporarily unavailable.'}
        </p>
      </section>
    )
  }

  const isBusy = props.status === 'loading-session' || props.status === 'confirming'

  return (
    <section
      aria-busy={isBusy}
      aria-labelledby="checkout-heading"
      className="rounded-xl border border-slate-800 bg-slate-900/50 p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="checkout-heading" className="text-lg font-semibold text-white">
          Complete your purchase
        </h2>
        {props.onCancel && (
          <button
            className={cancelButtonClass}
            disabled={props.status === 'confirming'}
            onClick={props.onCancel}
            type="button"
          >
            {props.status === 'pending-fulfillment' ? 'Done' : (props.cancelLabel ?? 'Cancel purchase')}
          </button>
        )}
      </div>

      {props.packageName && (
        <p className="mt-2 text-sm text-slate-300">
          Paying for <span className="font-semibold text-white">{props.packageName}</span>
          {props.packageAmountLabel && (
            <>
              {' '}
              <span aria-hidden="true">-</span>{' '}
              <span className="font-semibold text-emerald-300">
                {props.packageAmountLabel}
              </span>
            </>
          )}
        </p>
      )}

      {/*
        The form sits outside the status switch so it keeps one React instance
        across status changes. Remounting it after a failed confirm would
        discard what the buyer typed.
      */}
      {SHOWS_FORM.has(props.status) && props.renderForm && (
        <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          {props.renderForm()}
        </div>
      )}

      {props.status === 'loading-session' && !props.renderForm && (
        <div
          aria-hidden="true"
          className="mt-4 h-40 animate-pulse rounded-lg bg-slate-800/60 motion-reduce:animate-none"
          data-testid="checkout-skeleton"
        />
      )}

      {renderStatusBody(props, statusRegionRef)}
    </section>
  )
}

function renderStatusBody(
  props: BillingCheckoutDumbProps,
  statusRegionRef: React.RefObject<HTMLDivElement | null>,
) {
  switch (props.status) {
    case 'loading-session':
      return (
        <p
          aria-live="polite"
          className="mt-4 rounded-md border border-slate-800 bg-slate-950/70 px-3 py-3 text-sm text-slate-300"
          role="status"
        >
          {props.message ?? 'Preparing secure checkout...'}
        </p>
      )

    case 'confirming':
      return (
        <p
          aria-live="polite"
          className="mt-4 rounded-md border border-slate-800 bg-slate-950/70 px-3 py-3 text-sm text-slate-300"
          role="status"
        >
          Confirming your payment...
        </p>
      )

    case 'failed':
      return (
        <div
          className="mt-4 rounded-md border border-red-900 bg-red-950/30 px-3 py-3"
          data-testid="checkout-status-region"
          ref={statusRegionRef}
          tabIndex={-1}
        >
          <p className="text-pretty text-sm text-red-200" role="alert">
            {props.message ??
              "We couldn't process your payment. Please review your details and try again, or cancel to choose a different package."}
          </p>
          <button
            className="mt-3 inline-flex rounded-md border border-red-400 px-3 py-1.5 text-sm font-medium text-red-200 transition hover:bg-red-500/20"
            onClick={props.onRetry}
            type="button"
          >
            Try again
          </button>
        </div>
      )

    case 'expired':
      return (
        <div
          className="mt-4 rounded-md border border-red-900 bg-red-950/30 px-3 py-3"
          data-testid="checkout-status-region"
          ref={statusRegionRef}
          tabIndex={-1}
        >
          <p className="text-pretty text-sm text-red-200" role="alert">
            This checkout session expired and you were not charged. Start over to
            buy a pack.
          </p>
          <button
            className="mt-3 inline-flex rounded-md border border-red-400 px-3 py-1.5 text-sm font-medium text-red-200 transition hover:bg-red-500/20"
            onClick={props.onRetry}
            type="button"
          >
            Start over
          </button>
        </div>
      )

    case 'pending-fulfillment':
      return renderFulfillment(props, statusRegionRef)

    case 'ready':
      return null

    case 'idle':
    case 'setup-error':
      return null
  }
}

function renderFulfillment(
  props: BillingCheckoutDumbProps,
  statusRegionRef: React.RefObject<HTMLDivElement | null>,
) {
  const phase = props.fulfillment ?? 'polling'

  if (props.kind === 'plan') {
    return renderPlanFulfillment(props, phase, statusRegionRef)
  }

  return (
    <div
      className="mt-4 rounded-md border border-amber-700/60 bg-amber-950/30 px-3 py-3"
      data-testid="checkout-status-region"
      ref={statusRegionRef}
      tabIndex={-1}
    >
      <p aria-live="polite" className="text-pretty text-sm text-amber-200" role="status">
        {phase === 'polling' && 'Payment received, credits on the way.'}
        {phase === 'processing' &&
          'Your payment is processing. Credits are added once it settles.'}
        {phase === 'updated' && props.credits === undefined && 'Credits added.'}
        {phase === 'updated' && props.credits !== undefined && (
          <>
            Credits added. Your balance is{' '}
            <span className="tabular-nums">{props.credits}</span> credits.
          </>
        )}
        {phase === 'timed-out' && 'Payment received. Your credits are on the way; refresh later.'}
      </p>
      {(phase === 'timed-out' || phase === 'processing') && (
        <button
          className="mt-3 inline-flex rounded-md border border-amber-400 px-3 py-1.5 text-sm font-medium text-amber-200 transition hover:bg-amber-500/20"
          onClick={props.onRefreshBalance}
          type="button"
        >
          Check balance now
        </button>
      )}
    </div>
  )
}

function renderPlanFulfillment(
  props: BillingCheckoutDumbProps,
  phase: FulfillmentView,
  statusRegionRef: React.RefObject<HTMLDivElement | null>,
) {
  return (
    <div
      className="mt-4 rounded-md border border-amber-700/60 bg-amber-950/30 px-3 py-3"
      data-testid="checkout-status-region"
      ref={statusRegionRef}
      tabIndex={-1}
    >
      <p aria-live="polite" className="text-pretty text-sm text-amber-200" role="status">
        {phase === 'polling' && 'Payment received. Setting up your plan...'}
        {phase === 'processing' &&
          'Your payment is processing. Your plan starts once it settles.'}
        {phase === 'updated' && props.subscribedCredits === undefined && 'Subscribed. Credits added.'}
        {phase === 'updated' && props.subscribedCredits !== undefined && (
          <>
            Subscribed. <span className="tabular-nums">{props.subscribedCredits}</span> credits
            added.
          </>
        )}
        {phase === 'timed-out' && 'Your plan is being set up. Refresh in a minute.'}
      </p>
      {(phase === 'timed-out' || phase === 'processing') && (
        <button
          className="mt-3 inline-flex rounded-md border border-amber-400 px-3 py-1.5 text-sm font-medium text-amber-200 transition hover:bg-amber-500/20"
          onClick={props.onRefreshBalance}
          type="button"
        >
          Check again
        </button>
      )}
    </div>
  )
}
