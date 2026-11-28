import type { CreditPackage } from '@mako/shared'
import { listCatalogItems } from './catalog'

export const CREDIT_PACKAGES: readonly CreditPackage[] = listCatalogItems('credit_pack').map(function toPackage(item) {
  return {
    package_id: item.lookup_key,
    display_name: item.display_name,
    amount_cents: item.amount_cents,
    credits_granted: item.credits_granted,
  }
})

export function listCreditPackages(): CreditPackage[] {
  return CREDIT_PACKAGES.map(function clone(pkg) { return { ...pkg } })
}

export function findCreditPackage(packageId: string): CreditPackage | undefined {
  return CREDIT_PACKAGES.find(function matchId(pkg) { return pkg.package_id === packageId })
}
