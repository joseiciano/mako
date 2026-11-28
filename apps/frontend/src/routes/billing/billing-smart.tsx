import { useEffect, useRef, useState } from 'react'
import type { CreditPackage } from '@mako/shared'
import { useAccount } from '#/hooks/use-account'
import {
  useCreatePortalSession,
  useCreditPackages,
  useSubscription,
} from '#/hooks/use-payments'
import { useTransactionHistory } from '#/hooks/use-transaction-history'
import { formatCentsToUsd } from '#/lib/format-currency'
import { BillingCheckoutReturn } from './billing-checkout-return-smart'
import { BillingCheckout } from './billing-checkout-smart'
import { BillingDumb } from './billing-dumb'
import { describePortalError, PORTAL_GENERIC_ERROR } from './billing-portal-error'

export type BillingSmartProps = {
  /** Checkout Session id from `?session_id=` after a Stripe redirect. */
  returnSessionId?: string
  /** Called once the returned id is read, so the route can drop the parameter. */
  onReturnHandled?: () => void
}

export function BillingSmart(props: BillingSmartProps) {
  const accountQuery = useAccount()
  const packagesQuery = useCreditPackages()
  const transactionsQuery = useTransactionHistory()
  const subscriptionQuery = useSubscription()
  const portalSession = useCreatePortalSession()
  const [selectedPackageId, setSelectedPackageId] = useState<string>()
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false)
  // Kept in state so the return view survives the parameter being removed.
  const [returnSessionId, setReturnSessionId] = useState(props.returnSessionId)
  const [portalUrlRejected, setPortalUrlRejected] = useState(false)
  const returnHandledRef = useRef(false)

  useEffect(function clearReturnParameter() {
    if (!props.returnSessionId || returnHandledRef.current) {
      return
    }
    returnHandledRef.current = true
    props.onReturnHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Coming back from the portal can show a cached account. Refetch it unless
  // a request is already in flight (a cold load or a stale cache).
  useEffect(function refreshAccountOnReturn() {
    if (accountQuery.data && !accountQuery.isFetching) {
      void accountQuery.refetch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (accountQuery.isPending) {
    return <BillingDumb state="loading" />
  }

  if (accountQuery.isError) {
    return (
      <BillingDumb
        state="error"
        errorMessage={accountQuery.error.message}
        onRetry={accountQuery.refetch}
        isRetrying={accountQuery.isFetching}
      />
    )
  }

  const account = accountQuery.data

  if (!account) {
    return <BillingDumb state="error" errorMessage="Unable to load billing balances." />
  }

  function handleManageSubscription() {
    setPortalUrlRejected(false)
    portalSession.mutate(undefined, {
      onSuccess: function openPortal(session) {
        if (!isHttpsUrl(session.url)) {
          setPortalUrlRejected(true)
          return
        }
        window.location.assign(session.url)
      },
    })
  }

  function handleSelectPackage(packageId: string) {
    setSelectedPackageId(packageId)
  }

  function handlePurchase() {
    if (selectedPackageId) {
      setReturnSessionId(undefined)
      setIsCheckoutOpen(true)
    }
  }

  const selectedPackage = packagesQuery.data?.packages.find(
    function findSelected(pkg: CreditPackage) {
      return pkg.package_id === selectedPackageId
    },
  )

  function handleCheckoutCancel() {
    setIsCheckoutOpen(false)
  }

  return (
    <BillingDumb
      state="populated"
      account={account}
      packages={packagesQuery.data?.packages}
      packagesLoading={packagesQuery.isPending}
      packagesError={
        packagesQuery.isError ? packagesQuery.error.message : undefined
      }
      isRetryingPackages={packagesQuery.isFetching}
      onRetryPackages={packagesQuery.refetch}
      selectedPackageId={selectedPackageId}
      onSelectPackage={handleSelectPackage}
      onPurchase={handlePurchase}
      subscription={subscriptionQuery.data?.subscription}
      subscriptionLoading={subscriptionQuery.isPending}
      subscriptionError={
        subscriptionQuery.isError ? subscriptionQuery.error.message : undefined
      }
      isRetryingSubscription={subscriptionQuery.isFetching}
      onRetrySubscription={function retrySubscription() {
        void subscriptionQuery.refetch()
      }}
      onManageSubscription={handleManageSubscription}
      isManagingSubscription={portalSession.isPending}
      manageSubscriptionError={
        describePortalError(portalSession.error) ??
        (portalUrlRejected ? PORTAL_GENERIC_ERROR : undefined)
      }
      transactions={transactionsQuery.data?.transactions}
      transactionsTotal={transactionsQuery.data?.total}
      transactionsLoading={transactionsQuery.isPending}
      transactionsError={
        transactionsQuery.isError ? transactionsQuery.error.message : undefined
      }
      isRetryingTransactions={transactionsQuery.isFetching}
      onRetryTransactions={transactionsQuery.refetch}
      renderReturn={
        returnSessionId
          ? function renderReturn() {
              return (
                <BillingCheckoutReturn
                  sessionId={returnSessionId}
                  onDismiss={function handleReturnDismiss() {
                    setReturnSessionId(undefined)
                  }}
                />
              )
            }
          : undefined
      }
      renderCheckout={
        isCheckoutOpen && selectedPackage
          ? function renderCheckout() {
              return (
                <BillingCheckout
                  lookupKey={selectedPackage.package_id}
                  packageName={selectedPackage.display_name}
                  packageAmountLabel={formatCentsToUsd(selectedPackage.amount_cents)}
                  onCancel={handleCheckoutCancel}
                />
              )
            }
          : undefined
      }
    />
  )
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}
