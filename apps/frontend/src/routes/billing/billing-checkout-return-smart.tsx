import { useQueryClient } from '@tanstack/react-query'
import { useFulfillmentPolling } from '#/hooks/use-fulfillment-polling'
import { useCheckoutSessionStatus } from '#/hooks/use-payments'
import { refreshBillingQueries } from '#/lib/refresh-billing-queries'
import { BillingCheckoutDumb } from './billing-checkout-dumb'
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

  const status = deriveReturnStatus(sessionQuery)
  const polling = useFulfillmentPolling({ enabled: status === 'pending-fulfillment' })

  return (
    <BillingCheckoutDumb
      status={status}
      message={returnMessage(status, sessionQuery.error)}
      onCancel={props.onDismiss}
      onRetry={function handleRetry() {
        if (status === 'failed') {
          void sessionQuery.refetch()
          return
        }
        props.onDismiss()
      }}
      onRefreshBalance={function handleRefresh() {
        void refreshBillingQueries(queryClient)
      }}
      fulfillment={polling.phase}
      credits={polling.credits}
    />
  )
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
