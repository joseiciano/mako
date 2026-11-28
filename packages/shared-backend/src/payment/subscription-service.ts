import type { SubscriptionState } from '@mako/shared'
import { findCatalogItem } from './catalog'
import type { SubscriptionRepository } from './subscription-repository'

/** Reads the user's subscription from Postgres only; it never calls Stripe. */
export class SubscriptionService {
  constructor(private readonly repository: Pick<SubscriptionRepository, 'findLiveByUser'>) {}

  async getSubscription(userId: string): Promise<SubscriptionState | null> {
    const record = await this.repository.findLiveByUser(userId)
    if (!record) {
      return null
    }
    const plan = findCatalogItem(record.lookupKey)
    if (!plan || plan.kind !== 'subscription_plan') {
      throw new Error(`Stored subscription "${record.id}" has lookup key "${record.lookupKey}", which is not a catalog subscription plan.`)
    }
    return {
      lookup_key: plan.lookup_key,
      display_name: plan.display_name,
      status: record.status,
      current_period_end: record.currentPeriodEnd.toISOString(),
      cancel_at_period_end: record.cancelAtPeriodEnd,
      scheduled_lookup_key: record.scheduledLookupKey,
      credits_per_period: plan.credits_per_period,
    }
  }
}
