import { describe, expect, it, vi } from 'vitest'
import { subscriptionStateResponseSchema } from '@mako/shared'
import { SubscriptionService } from './subscription-service'
import type { SubscriptionRecord } from './subscription-repository'

const record: SubscriptionRecord = {
  id: 'sub_1',
  userId: 'user-1',
  stripeCustomerId: 'cus_1',
  lookupKey: 'mako_plan_intensive_monthly',
  status: 'past_due',
  currentPeriodEnd: new Date('2026-12-28T00:00:00.000Z'),
  cancelAtPeriodEnd: true,
  scheduledLookupKey: 'mako_plan_practice_monthly',
}

function setup(found: SubscriptionRecord | null) {
  const findLiveByUser = vi.fn().mockResolvedValue(found)
  return { service: new SubscriptionService({ findLiveByUser }), findLiveByUser }
}

describe('SubscriptionService.getSubscription', function getSubscriptionSuite() {
  it('returns null when the user has no live subscription', async function testNull() {
    const { service, findLiveByUser } = setup(null)

    expect(await service.getSubscription('user-1')).toBeNull()
    expect(findLiveByUser).toHaveBeenCalledWith('user-1')
  })

  it('builds the response row from the stored subscription and the catalog', async function testRow() {
    const { service } = setup(record)

    const state = await service.getSubscription('user-1')

    expect(state).toEqual({
      lookup_key: 'mako_plan_intensive_monthly',
      display_name: 'Intensive',
      status: 'past_due',
      current_period_end: '2026-12-28T00:00:00.000Z',
      cancel_at_period_end: true,
      scheduled_lookup_key: 'mako_plan_practice_monthly',
      credits_per_period: 12,
    })
    expect(subscriptionStateResponseSchema.parse({ subscription: state }).subscription).toEqual(state)
  })

  it('throws when the stored plan is not a catalog subscription plan', async function testUnknownPlan() {
    const { service } = setup({ ...record, lookupKey: 'mako_credits_5' })

    await expect(service.getSubscription('user-1')).rejects.toThrow('mako_credits_5')
  })
})
