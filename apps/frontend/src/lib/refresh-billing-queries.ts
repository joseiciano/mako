import type { QueryClient } from '@tanstack/react-query'
import { accountQueryKey } from '#/hooks/use-account'
import { subscriptionQueryKey } from '#/hooks/use-payments'
import { transactionHistoryQueryKey } from '#/hooks/use-transaction-history'

// Re-reads the server state the fulfillment webhook changes: the balance and
// the credit history, and for a plan purchase the subscription row.
export async function refreshBillingQueries(
  queryClient: QueryClient,
  options: { includeSubscription?: boolean } = {},
) {
  await Promise.all([
    options.includeSubscription
      ? queryClient.invalidateQueries({ queryKey: subscriptionQueryKey, exact: true })
      : undefined,
    queryClient.invalidateQueries({ queryKey: accountQueryKey, exact: true }),
    queryClient.invalidateQueries({ queryKey: transactionHistoryQueryKey }),
  ])
}
