import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import { SubscriptionSync, isSubscriptionSyncEvent } from './subscription-sync'
import type { SubscriptionRecord } from './subscription-repository'

const PERIOD_END = 1798416000

type SubOverrides = Partial<{
  status: string
  customer: unknown
  metadata: Record<string, string>
  cancel_at_period_end: boolean
  items: unknown[]
  schedule: unknown
}>

function subscription(overrides: SubOverrides = {}) {
  return {
    id: 'sub_1',
    status: 'active',
    customer: 'cus_1',
    metadata: { user_id: 'user-1' },
    cancel_at_period_end: false,
    schedule: null,
    items: {
      data: overrides.items ?? [{ current_period_end: PERIOD_END, price: { id: 'price_p', lookup_key: 'mako_plan_practice_monthly' } }],
    },
    ...overrides,
    ...(overrides.items ? { items: { data: overrides.items } } : {}),
  }
}

function schedule(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sub_sched_1',
    status: 'active',
    subscription: 'sub_1',
    released_subscription: null,
    current_phase: { start_date: 1795824000, end_date: PERIOD_END },
    phases: [
      { start_date: 1795824000, end_date: PERIOD_END, items: [{ price: 'price_p' }] },
      { start_date: PERIOD_END, end_date: PERIOD_END + 2592000, items: [{ price: 'price_i' }] },
    ],
    ...overrides,
  }
}

function setup(options: { sub?: unknown; owner?: string | null; upsertError?: unknown; live?: SubscriptionRecord | null; trust?: boolean } = {}) {
  const retrieve = vi.fn().mockResolvedValue(options.sub ?? subscription())
  const priceRetrieve = vi.fn().mockImplementation(async function price(id: string) {
    return { id, lookup_key: id === 'price_i' ? 'mako_plan_intensive_monthly' : 'mako_plan_practice_monthly' }
  })
  const stripe = { subscriptions: { retrieve }, prices: { retrieve: priceRetrieve } } as unknown as Stripe
  const lookup = { findUserIdByStripeCustomerId: vi.fn().mockResolvedValue(options.owner === undefined ? 'user-1' : options.owner) }
  const upsert = vi.fn()
  if (options.upsertError) {
    upsert.mockRejectedValue(options.upsertError)
  }
  const findLiveByUser = vi.fn().mockResolvedValue(options.live ?? null)
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const sync = new SubscriptionSync(stripe, lookup, { upsert, findLiveByUser }, logger, options.trust ?? false)
  return { sync, retrieve, priceRetrieve, upsert, findLiveByUser, logger }
}

function event(type: string, object: unknown): Stripe.Event {
  return { type, data: { object } } as unknown as Stripe.Event
}

describe('isSubscriptionSyncEvent', function eventTypeSuite() {
  it('accepts subscription and schedule events and rejects others', function testTypes() {
    for (const type of [
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'subscription_schedule.created',
      'subscription_schedule.updated',
      'subscription_schedule.released',
      'subscription_schedule.canceled',
    ]) {
      expect(isSubscriptionSyncEvent(event(type, {}))).toBe(true)
    }
    expect(isSubscriptionSyncEvent(event('customer.subscription.paused', {}))).toBe(false)
    expect(isSubscriptionSyncEvent(event('invoice.paid', {}))).toBe(false)
  })
})

describe('SubscriptionSync', function subscriptionSyncSuite() {
  it('upserts the retrieved subscription with the period end taken from the item', async function testUpsert() {
    const { sync, retrieve, upsert } = setup()

    await sync.syncFromEvent(event('customer.subscription.created', { id: 'sub_1', status: 'incomplete' }))

    expect(retrieve).toHaveBeenCalledWith('sub_1', { expand: ['schedule'] })
    expect(upsert).toHaveBeenCalledWith({
      id: 'sub_1',
      userId: 'user-1',
      stripeCustomerId: 'cus_1',
      lookupKey: 'mako_plan_practice_monthly',
      status: 'active',
      currentPeriodEnd: new Date(PERIOD_END * 1000),
      cancelAtPeriodEnd: false,
      scheduledLookupKey: null,
    })
  })

  it('writes the retrieved state, not the stale event payload, when events arrive late', async function testOutOfOrder() {
    const { sync, upsert } = setup({ sub: subscription({ status: 'canceled' }) })

    await sync.syncFromEvent(event('customer.subscription.updated', { id: 'sub_1', status: 'active', cancel_at_period_end: false }))

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ status: 'canceled' }))
  })

  it('upserts the event subscription without retrieving when the trust seam is on', async function testTrust() {
    const { sync, retrieve, upsert } = setup({ trust: true })

    await sync.syncFromEvent(event('customer.subscription.updated', subscription({ status: 'past_due' })))

    expect(retrieve).not.toHaveBeenCalled()
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'sub_1', status: 'past_due', currentPeriodEnd: new Date(PERIOD_END * 1000) }))
  })

  it('retrieves for a trusted setup when the event carries no items, and for schedule events', async function testTrustFallback() {
    const { sync, retrieve } = setup({ trust: true })

    await sync.syncFromEvent(event('customer.subscription.updated', { id: 'sub_1', status: 'active' }))
    await sync.syncFromEvent(event('subscription_schedule.updated', { id: 'sub_sched_1', subscription: 'sub_1' }))

    expect(retrieve).toHaveBeenCalledTimes(2)
  })

  it('syncs a deleted subscription as canceled from Stripe', async function testDeleted() {
    const { sync, upsert } = setup({ sub: subscription({ status: 'canceled' }) })

    await sync.syncFromEvent(event('customer.subscription.deleted', { id: 'sub_1' }))

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'sub_1', status: 'canceled' }))
  })

  it('reads scheduled_lookup_key from the next schedule phase', async function testScheduled() {
    const { sync, upsert, priceRetrieve } = setup({ sub: subscription({ schedule: schedule() }) })

    await sync.syncFromEvent(event('subscription_schedule.created', { id: 'sub_sched_1', subscription: 'sub_1' }))

    expect(priceRetrieve).toHaveBeenCalledWith('price_i')
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ scheduledLookupKey: 'mako_plan_intensive_monthly' }))
  })

  it('uses an expanded phase price without another Stripe call', async function testExpandedPrice() {
    const [current, next] = schedule().phases
    const phases = [current, { ...next, items: [{ price: { id: 'price_i', lookup_key: 'mako_plan_intensive_monthly' } }] }]
    const { sync, upsert, priceRetrieve } = setup({ sub: subscription({ schedule: schedule({ phases }) }) })

    await sync.syncSubscription('sub_1')

    expect(priceRetrieve).not.toHaveBeenCalled()
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ scheduledLookupKey: 'mako_plan_intensive_monthly' }))
  })

  it('leaves scheduled_lookup_key null when the schedule is released, canceled, or changes nothing', async function testNoScheduled() {
    for (const sched of [
      schedule({ status: 'released' }),
      schedule({ status: 'canceled' }),
      schedule({ phases: [schedule().phases[0]] }),
      schedule({ phases: [schedule().phases[0], { ...schedule().phases[1], items: [{ price: 'price_p' }] }] }),
    ]) {
      const { sync, upsert } = setup({ sub: subscription({ schedule: sched }) })
      await sync.syncSubscription('sub_1')
      expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ scheduledLookupKey: null }))
    }
  })

  it('re-syncs the linked subscription for each schedule event, including released ones', async function testScheduleEvents() {
    for (const [type, object] of [
      ['subscription_schedule.updated', { id: 's', subscription: 'sub_1', released_subscription: null }],
      ['subscription_schedule.canceled', { id: 's', subscription: { id: 'sub_1' }, released_subscription: null }],
      ['subscription_schedule.released', { id: 's', subscription: null, released_subscription: 'sub_1' }],
    ] as const) {
      const { sync, retrieve } = setup()
      await sync.syncFromEvent(event(type, object))
      expect(retrieve).toHaveBeenCalledWith('sub_1', { expand: ['schedule'] })
    }
  })

  it('skips a schedule event that has no linked subscription', async function testNoLinked() {
    const { sync, retrieve, upsert } = setup()

    await sync.syncFromEvent(event('subscription_schedule.created', { id: 's', subscription: null, released_subscription: null }))

    expect(retrieve).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('logs subscription.unmapped and writes nothing when the metadata user is not the customer owner', async function testMismatch() {
    const { sync, upsert, logger } = setup({ owner: 'user-2' })

    await expect(sync.syncSubscription('sub_1')).resolves.toBe('unmapped')

    expect(upsert).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('subscription.unmapped', {
      reason: 'user_mismatch',
      subscriptionId: 'sub_1',
      customerId: 'cus_1',
      metadataUserId: 'user-1',
      ownerUserId: 'user-2',
    })
  })

  it('logs subscription.unmapped for an unknown customer and for missing metadata', async function testUnknown() {
    const unknown = setup({ owner: null })
    await expect(unknown.sync.syncSubscription('sub_1')).resolves.toBe('unmapped')
    expect(unknown.logger.error).toHaveBeenCalledWith('subscription.unmapped', expect.objectContaining({ reason: 'customer_unknown' }))

    const noMeta = setup({ sub: subscription({ metadata: {} }) })
    await expect(noMeta.sync.syncSubscription('sub_1')).resolves.toBe('unmapped')
    expect(noMeta.upsert).not.toHaveBeenCalled()
  })

  it('reads the customer id from an expanded customer object', async function testExpandedCustomer() {
    const { sync, upsert } = setup({ sub: subscription({ customer: { id: 'cus_1' } }) })

    await sync.syncSubscription('sub_1')

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ stripeCustomerId: 'cus_1' }))
  })

  it('logs subscription.duplicate_live with both ids and the user, then acknowledges', async function testDuplicate() {
    const { sync, logger } = setup({
      upsertError: { code: '23505', constraint: 'idx_stripe_subscriptions_live_user' },
      live: { id: 'sub_0' } as SubscriptionRecord,
    })

    await expect(sync.syncSubscription('sub_1')).resolves.toBe('duplicate_live')

    expect(logger.error).toHaveBeenCalledWith('subscription.duplicate_live', {
      subscriptionId: 'sub_1',
      existingSubscriptionId: 'sub_0',
      userId: 'user-1',
      customerId: 'cus_1',
    })
  })

  it('rethrows other database errors so the webhook returns 5xx', async function testDbError() {
    const { sync } = setup({ upsertError: new Error('connection reset') })

    await expect(sync.syncSubscription('sub_1')).rejects.toThrow('connection reset')
  })

  it('rethrows Stripe retrieve errors so the webhook returns 5xx', async function testStripeError() {
    const { sync, retrieve, upsert } = setup()
    retrieve.mockRejectedValue(new Error('stripe 503'))

    await expect(sync.syncSubscription('sub_1')).rejects.toThrow('stripe 503')
    expect(upsert).not.toHaveBeenCalled()
  })

  it('logs subscription.unrecognized_plan and writes nothing for a non-catalog price or several items', async function testUnrecognized() {
    const foreign = setup({ sub: subscription({ items: [{ current_period_end: PERIOD_END, price: { id: 'p', lookup_key: 'other' } }] }) })
    await expect(foreign.sync.syncSubscription('sub_1')).resolves.toBe('unrecognized_plan')
    expect(foreign.logger.error).toHaveBeenCalledWith('subscription.unrecognized_plan', expect.objectContaining({ subscriptionId: 'sub_1', userId: 'user-1', lookupKey: 'other' }))
    expect(foreign.upsert).not.toHaveBeenCalled()

    const two = setup({
      sub: subscription({
        items: [
          { current_period_end: PERIOD_END, price: { id: 'a', lookup_key: 'mako_plan_practice_monthly' } },
          { current_period_end: PERIOD_END, price: { id: 'b', lookup_key: 'mako_plan_intensive_monthly' } },
        ],
      }),
    })
    await expect(two.sync.syncSubscription('sub_1')).resolves.toBe('unrecognized_plan')
    expect(two.upsert).not.toHaveBeenCalled()
  })

  it('never logs email addresses or card data', async function testLogHygiene() {
    const { sync, logger } = setup({ owner: 'user-2' })
    await sync.syncSubscription('sub_1')
    expect(JSON.stringify(logger.error.mock.calls)).not.toMatch(/@|card|email/i)
  })
})
