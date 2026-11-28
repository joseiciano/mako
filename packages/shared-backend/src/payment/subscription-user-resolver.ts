import type { StripeCustomerRepository } from './stripe-customer-repository'

export type SubscriptionUserLookup = Pick<StripeCustomerRepository, 'findUserIdByStripeCustomerId'>

export type SubscriptionUserResolution =
  | { userId: string }
  | {
      userId: null
      reason: 'missing_metadata' | 'customer_unknown' | 'user_mismatch'
      /** Live user who owns the customer, when there is one; for the error log. */
      ownerUserId: string | null
    }

/**
 * Maps a Stripe subscription (or an invoice's subscription) to a Mako user.
 * `metadataUserId` is the `user_id` that Checkout stamps on the subscription. It is
 * accepted only when it equals the live user who owns `customerId`, so neither
 * value is trusted alone. Callers log `subscription.unmapped` and acknowledge when
 * `userId` is null.
 */
export async function resolveSubscriptionUser(
  lookup: SubscriptionUserLookup,
  metadataUserId: string | null | undefined,
  customerId: string,
): Promise<SubscriptionUserResolution> {
  const ownerUserId = await lookup.findUserIdByStripeCustomerId(customerId)
  if (!metadataUserId) {
    return { userId: null, reason: 'missing_metadata', ownerUserId }
  }
  if (!ownerUserId) {
    return { userId: null, reason: 'customer_unknown', ownerUserId: null }
  }
  if (ownerUserId !== metadataUserId) {
    return { userId: null, reason: 'user_mismatch', ownerUserId }
  }
  return { userId: ownerUserId }
}
