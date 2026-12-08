import type { Stripe } from 'stripe'
import { findCatalogItem } from './catalog'
import { isLiveSubscriptionConflict, type SubscriptionRecord, type SubscriptionRepository } from './subscription-repository'
import { resolveSubscriptionUser, type SubscriptionUserLookup } from './subscription-user-resolver'
import type { PaymentServiceLogger } from './types'

export type SubscriptionSyncOutcome = 'synced' | 'unmapped' | 'duplicate_live' | 'unrecognized_plan'

type SubscriptionStore = Pick<SubscriptionRepository, 'upsert' | 'findLiveByUser'>

const SUBSCRIPTION_EVENT_TYPES = [
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
] as const

const SCHEDULE_EVENT_TYPES = [
  'subscription_schedule.created',
  'subscription_schedule.updated',
  'subscription_schedule.released',
  'subscription_schedule.canceled',
] as const

export function isSubscriptionSyncEvent(event: Stripe.Event): boolean {
  const type: string = event.type
  return (
    (SUBSCRIPTION_EVENT_TYPES as readonly string[]).includes(type) ||
    (SCHEDULE_EVENT_TYPES as readonly string[]).includes(type)
  )
}

/**
 * Keeps `stripe_subscriptions` equal to Stripe's current state. Events only say
 * which subscription changed: the subscription is retrieved from Stripe
 * and upserted (only with `trustEventPayload`, local fakes, is the event's own
 * subscription object used), so a late or replayed event writes the same current state.
 * Stripe and database failures propagate so the webhook returns 5xx; unmapped
 * users, unrecognized plans, and duplicate live subscriptions are logged and
 * acknowledged because a retry cannot fix them.
 */
export class SubscriptionSync {
  constructor(
    private readonly stripe: Stripe,
    private readonly userLookup: SubscriptionUserLookup,
    private readonly store: SubscriptionStore,
    private readonly logger: PaymentServiceLogger,
    private readonly trustEventPayload: boolean = false,
  ) {}

  async syncFromEvent(event: Stripe.Event): Promise<void> {
    const subscriptionId = linkedSubscriptionId(event)
    if (!subscriptionId) {
      this.logger.info('subscription.schedule_without_subscription', { eventType: event.type })
      return
    }
    const embedded = this.trustEventPayload ? embeddedSubscription(event) : null
    await this.syncSubscription(subscriptionId, embedded ?? undefined)
  }

  async syncSubscription(subscriptionId: string, trusted?: Stripe.Subscription): Promise<SubscriptionSyncOutcome> {
    const subscription = trusted ?? await this.stripe.subscriptions.retrieve(subscriptionId, { expand: ['schedule'] })
    const customerId = idOf(subscription.customer)
    const metadataUserId = subscription.metadata?.user_id

    const resolution = await resolveSubscriptionUser(this.userLookup, metadataUserId, customerId)
    if (resolution.userId === null) {
      this.logger.error('subscription.unmapped', {
        reason: resolution.reason,
        subscriptionId,
        customerId,
        metadataUserId: metadataUserId ?? null,
        ownerUserId: resolution.ownerUserId,
      })
      return 'unmapped'
    }
    const userId = resolution.userId

    const items = subscription.items.data
    const lookupKey = items.length === 1 ? items[0].price.lookup_key : null
    if (items.length !== 1 || findCatalogItem(lookupKey ?? '')?.kind !== 'subscription_plan') {
      this.logger.error('subscription.unrecognized_plan', {
        subscriptionId,
        customerId,
        userId,
        itemCount: items.length,
        lookupKey,
      })
      return 'unrecognized_plan'
    }

    const record: SubscriptionRecord = {
      id: subscription.id,
      userId,
      stripeCustomerId: customerId,
      lookupKey: lookupKey as string,
      status: subscription.status,
      currentPeriodEnd: new Date(items[0].current_period_end * 1000),
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      scheduledLookupKey: await this.scheduledLookupKey(subscription.schedule, lookupKey as string),
    }

    try {
      await this.store.upsert(record)
    } catch (error) {
      if (!isLiveSubscriptionConflict(error)) {
        throw error
      }
      const existing = await this.store.findLiveByUser(userId)
      this.logger.error('subscription.duplicate_live', {
        subscriptionId,
        existingSubscriptionId: existing?.id ?? null,
        userId,
        customerId,
      })
      return 'duplicate_live'
    }

    this.logger.info('subscription.synced', { subscriptionId, userId, status: record.status })
    return 'synced'
  }

  /** The plan the next schedule phase switches to, or null when no different plan is scheduled. */
  private async scheduledLookupKey(
    schedule: Stripe.Subscription['schedule'],
    currentLookupKey: string,
  ): Promise<string | null> {
    if (!schedule || typeof schedule === 'string') {
      return null
    }
    if (schedule.status !== 'active' && schedule.status !== 'not_started') {
      return null
    }
    const currentEnd = schedule.current_phase?.end_date
    if (currentEnd === undefined) {
      return null
    }
    const nextPhase = schedule.phases.find(function startsAfterCurrent(phase) {
      return phase.start_date >= currentEnd
    })
    if (!nextPhase || nextPhase.items.length !== 1) {
      return null
    }
    const price = nextPhase.items[0].price
    const nextKey = typeof price === 'string'
      ? (await this.stripe.prices.retrieve(price)).lookup_key
      : price.deleted ? null : price.lookup_key
    return nextKey && nextKey !== currentLookupKey ? nextKey : null
  }
}

function embeddedSubscription(event: Stripe.Event): Stripe.Subscription | null {
  if (!event.type.startsWith('customer.subscription.')) {
    return null
  }
  const object = event.data.object as Stripe.Subscription
  return object.items?.data?.length ? object : null
}

function linkedSubscriptionId(event: Stripe.Event): string | null {
  const object = event.data.object as { id: string; subscription?: unknown; released_subscription?: unknown }
  if (event.type.startsWith('customer.subscription.')) {
    return object.id
  }
  const linked = object.subscription ?? object.released_subscription
  if (!linked) {
    return null
  }
  return typeof linked === 'string' ? linked : (linked as { id: string }).id
}

function idOf(value: string | { id: string }): string {
  return typeof value === 'string' ? value : value.id
}
