import type { Stripe } from 'stripe'
import type { SubscriptionRepository } from './subscription-repository'

/**
 * Stops live Stripe subscriptions at once. Shaped to satisfy the account
 * module's `AccountSubscriptionCanceller` port without importing it.
 * It never writes `stripe_subscriptions`: the `customer.subscription.deleted`
 * webhook syncs the row.
 */
export class StripeSubscriptionCanceller {
  constructor(
    private readonly stripe: Pick<Stripe, 'subscriptions'>,
    private readonly repository: Pick<SubscriptionRepository, 'findLiveByUser'>,
  ) {}

  async listLiveSubscriptionIds(userId: string): Promise<readonly string[]> {
    const live = await this.repository.findLiveByUser(userId)
    return live ? [live.id] : []
  }

  /** Resolves when the subscription is canceled or already gone; rethrows every other failure. */
  async cancelSubscription(subscriptionId: string): Promise<void> {
    try {
      await this.stripe.subscriptions.cancel(
        subscriptionId,
        { prorate: false, invoice_now: false },
        // Random per attempt: Stripe replays the first result for a key, including a failure, so a fixed key would block a retry.
        { idempotencyKey: `account-delete-cancel:${subscriptionId}:${crypto.randomUUID()}` },
      )
    } catch (error) {
      if (isStripeResourceMissing(error)) {
        return
      }
      throw error
    }
  }
}

function isStripeResourceMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing'
}
