import type { SubscriptionPlan } from '@mako/shared'

/**
 * The subscription state carries only the scheduled plan's lookup key, so the
 * name comes from the plans list. Until that list is known, or for an unknown
 * key, the label stays neutral.
 */
export function findPlanName(
  plans: SubscriptionPlan[] | undefined,
  lookupKey: string,
): string {
  const plan = plans?.find(function matchesKey(candidate) {
    return candidate.lookup_key === lookupKey
  })

  return plan?.display_name ?? 'another plan'
}

export function formatSubscriptionStatus(status: string): string {
  const words = status.replaceAll('_', ' ').trim()

  if (words.length === 0) {
    return 'Unknown'
  }

  return words.charAt(0).toUpperCase() + words.slice(1)
}
