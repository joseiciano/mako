import { useState } from 'react'
import type { CreditPackage } from '@mako/shared'
import { useAccount } from '#/hooks/use-account'
import { useCreditPackages } from '#/hooks/use-payments'
import { useTransactionHistory } from '#/hooks/use-transaction-history'
import { formatCentsToUsd } from '#/lib/format-currency'
import { BillingCheckout } from './billing-checkout-smart'
import { BillingDumb } from './billing-dumb'

export function BillingSmart() {
  const accountQuery = useAccount()
  const packagesQuery = useCreditPackages()
  const transactionsQuery = useTransactionHistory()
  const [selectedPackageId, setSelectedPackageId] = useState<string>()
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false)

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

  function handleSelectPackage(packageId: string) {
    setSelectedPackageId(packageId)
  }

  function handlePurchase() {
    if (selectedPackageId) {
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
      transactions={transactionsQuery.data?.transactions}
      transactionsTotal={transactionsQuery.data?.total}
      transactionsLoading={transactionsQuery.isPending}
      transactionsError={
        transactionsQuery.isError ? transactionsQuery.error.message : undefined
      }
      isRetryingTransactions={transactionsQuery.isFetching}
      onRetryTransactions={transactionsQuery.refetch}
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
