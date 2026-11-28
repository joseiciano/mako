import type { CheckoutSessionStatusResponse } from '@mako/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAccount } from '#/hooks/use-account'
import { useFulfillmentPolling } from '#/hooks/use-fulfillment-polling'
import { useCheckoutSessionStatus } from '#/hooks/use-payments'
import { refreshBillingQueries } from '#/lib/refresh-billing-queries'
import { BillingCheckoutDumb, type FulfillmentView } from './billing-checkout-dumb'
import { readCheckoutKind, type CheckoutKind } from './billing-checkout-kind'
import type { CheckoutStatus } from './billing-checkout-state'

export type BillingCheckoutReturnProps = {
  /** Session id Stripe put in the `session_id` query parameter. */
  sessionId: string
  /** Leave the return view, back to choosing a pack. */
  onDismiss: () => void
}

const OPEN_SESSION_NOTICE =
  'Your earlier checkout was not completed and you were not charged. Choose a pack to start again.'

/**
 * Shows the outcome of a purchase after Stripe sent the buyer back to
 * /billing. The status comes from the server; the client secret is not
 * available after a redirect, so an `open` session is not resumed. The buyer
 * starts a fresh session by choosing a pack again.
 */
export function BillingCheckoutReturn(props: BillingCheckoutReturnProps) {
  const queryClient = useQueryClient()
  const sessionQuery = useCheckoutSessionStatus(props.sessionId)
  const account = useAccount()

  // The status endpoint does not say whether the session was a plan or a pack.
  const [kind] = useState(readCheckoutKind)
  const includeSubscription = kind === 'plan'

  const status = deriveReturnStatus(sessionQuery)
  const settlement = sessionQuery.data ? deriveSettlement(sessionQuery.data, kind) : undefined
  const polling = useFulfillmentPolling({
    enabled: status === 'pending-fulfillment' && settlement === 'awaiting-credits',
    watchSubscription: includeSubscription,
  })

  // The grant already happened, so only the page's balance and history may be stale.
  useEffect(
    function refreshWhenAlreadyFulfilled() {
      if (settlement === 'fulfilled') {
        void refreshBillingQueries(queryClient, { includeSubscription })
      }
    },
    [settlement, queryClient],
  )

  const fulfillment: FulfillmentView | undefined =
    settlement === 'fulfilled'
      ? 'updated'
      : settlement === 'processing'
        ? 'processing'
        : polling.phase

  return (
    <BillingCheckoutDumb
      status={status}
      message={returnMessage(status, sessionQuery.error)}
      cancelLabel="Dismiss"
      onCancel={function handleDismiss() {
        if (status === 'pending-fulfillment') {
          void refreshBillingQueries(queryClient, { includeSubscription })
        }
        props.onDismiss()
      }}
      onRetry={function handleRetry() {
        if (status === 'failed') {
          void sessionQuery.refetch()
          return
        }
        props.onDismiss()
      }}
      onRefreshBalance={function handleRefresh() {
        void refreshBillingQueries(queryClient, { includeSubscription })
      }}
      fulfillment={fulfillment}
      credits={settlement === 'fulfilled' ? account.data?.credits : polling.credits}
      kind={kind}
      subscribedCredits={polling.subscription?.credits_per_period}
    />
  )
}

type Settlement = 'fulfilled' | 'processing' | 'awaiting-credits'

// Only meaningful for a complete session. `unpaid` is a delayed payment method
// (for example a bank debit) that has not settled, so credits are not on the way yet.
// `fulfilled` is always false for a subscription session, so a plan never uses it.
function deriveSettlement(
  data: CheckoutSessionStatusResponse,
  kind: CheckoutKind,
): Settlement | undefined {
  if (data.status !== 'complete') {
    return undefined
  }
  if (data.payment_status === 'unpaid') {
    return 'processing'
  }
  return data.fulfilled && kind === 'pack' ? 'fulfilled' : 'awaiting-credits'
}

function deriveReturnStatus(
  query: ReturnType<typeof useCheckoutSessionStatus>,
): CheckoutStatus {
  if (query.isError) {
    return 'failed'
  }
  if (!query.data) {
    return 'loading-session'
  }
  switch (query.data.status) {
    case 'complete':
      return 'pending-fulfillment'
    case 'expired':
      return 'expired'
    case 'open':
      return 'idle'
  }
}

function returnMessage(status: CheckoutStatus, error: Error | null): string | undefined {
  switch (status) {
    case 'loading-session':
      return 'Checking your purchase...'
    case 'idle':
      return OPEN_SESSION_NOTICE
    case 'failed':
      return error?.message
    default:
      return undefined
  }
}
