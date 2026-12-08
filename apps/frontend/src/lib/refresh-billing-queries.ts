import type { QueryClient } from '@tanstack/react-query'
import { accountQueryKey } from '#/hooks/use-account'
import { transactionHistoryQueryKey } from '#/hooks/use-transaction-history'

// Re-reads the server state the fulfillment webhook changes: the balance and
// the credit history.
export async function refreshBillingQueries(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: accountQueryKey, exact: true }),
    queryClient.invalidateQueries({ queryKey: transactionHistoryQueryKey }),
  ])
}
