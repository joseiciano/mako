import type { AccountProfile } from '@mako/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { accountQueryKey } from './use-account'
import { transactionHistoryQueryKey } from './use-transaction-history'

export const FULFILLMENT_POLL_INTERVAL_MS = 2000
export const FULFILLMENT_POLL_TIMEOUT_MS = 30_000

export type FulfillmentPhase = 'polling' | 'updated' | 'timed-out'

type FulfillmentPolling = {
  phase: FulfillmentPhase
  /** Balance after the change; set once the phase is `updated`. */
  credits?: number
}

type Options = {
  enabled: boolean
  intervalMs?: number
  timeoutMs?: number
}

/**
 * After a payment the webhook grants credits asynchronously. Refreshes the
 * account and history queries, then re-reads the account on an interval until
 * the credit balance differs from the one seen when polling began, or the
 * timeout passes. It only reads server state; it never grants anything.
 */
export function useFulfillmentPolling(options: Options): FulfillmentPolling {
  const {
    enabled,
    intervalMs = FULFILLMENT_POLL_INTERVAL_MS,
    timeoutMs = FULFILLMENT_POLL_TIMEOUT_MS,
  } = options
  const queryClient = useQueryClient()
  const [result, setResult] = useState<FulfillmentPolling>({ phase: 'polling' })

  useEffect(
    function pollAccountBalance() {
      if (!enabled) {
        return
      }

      let stopped = false
      let inFlight = false
      let baseline = queryClient.getQueryData<AccountProfile>(accountQueryKey)?.credits
      setResult({ phase: 'polling' })

      void queryClient.invalidateQueries({ queryKey: accountQueryKey, exact: true })
      void queryClient.invalidateQueries({ queryKey: transactionHistoryQueryKey })

      function stop() {
        stopped = true
        clearInterval(intervalId)
        clearTimeout(timeoutId)
      }

      async function poll() {
        if (stopped || inFlight) {
          return
        }
        inFlight = true
        try {
          await queryClient.refetchQueries({ queryKey: accountQueryKey, exact: true })
        } finally {
          inFlight = false
        }
        if (stopped) {
          return
        }
        const credits = queryClient.getQueryData<AccountProfile>(accountQueryKey)?.credits
        if (credits === undefined) {
          return
        }
        if (baseline === undefined) {
          baseline = credits
          return
        }
        if (credits !== baseline) {
          stop()
          setResult({ phase: 'updated', credits })
          void queryClient.invalidateQueries({ queryKey: transactionHistoryQueryKey })
        }
      }

      const intervalId = setInterval(function tick() {
        void poll()
      }, intervalMs)
      const timeoutId = setTimeout(function giveUp() {
        stop()
        setResult({ phase: 'timed-out' })
      }, timeoutMs)

      return stop
    },
    [enabled, intervalMs, timeoutMs, queryClient],
  )

  return result
}
