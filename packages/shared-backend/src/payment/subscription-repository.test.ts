import { describe, expect, it } from 'vitest'
import type { SqlQuery } from '../index'
import {
  isLiveSubscriptionConflict,
  SubscriptionRepository,
  type SubscriptionRecord,
} from './subscription-repository'

function createExecutor(rows: unknown[] = []) {
  const queries: SqlQuery[] = []
  const executor = {
    async query<Row>(query: SqlQuery) {
      queries.push(query)
      return { rows: rows as Row[] }
    },
  }
  return { executor, queries }
}

const record: SubscriptionRecord = {
  id: 'sub_1',
  userId: 'user-1',
  stripeCustomerId: 'cus_1',
  lookupKey: 'mako_plan_practice_monthly',
  status: 'active',
  currentPeriodEnd: new Date('2026-12-28T00:00:00.000Z'),
  cancelAtPeriodEnd: false,
  scheduledLookupKey: null,
}

describe('SubscriptionRepository', function subscriptionRepositorySuite() {
  it('upserts by subscription id and keeps created_at on conflict', async function testUpsert() {
    const { executor, queries } = createExecutor()

    await new SubscriptionRepository(executor, () => new Date('2026-11-28T10:00:00.000Z')).upsert(record)

    const [query] = queries
    expect(query.text).toContain('INSERT INTO stripe_subscriptions')
    expect(query.text).toContain('ON CONFLICT (id) DO UPDATE')
    expect(query.text).not.toMatch(/DO UPDATE SET[^;]*created_at/)
    expect(query.values).toEqual([
      'sub_1',
      'user-1',
      'cus_1',
      'mako_plan_practice_monthly',
      'active',
      '2026-12-28T00:00:00.000Z',
      false,
      null,
      '2026-11-28T10:00:00.000Z',
      '2026-11-28T10:00:00.000Z',
    ])
  })

  it('reads the live subscription for a user and maps the row', async function testFindLive() {
    const { executor, queries } = createExecutor([
      {
        id: 'sub_1',
        user_id: 'user-1',
        stripe_customer_id: 'cus_1',
        lookup_key: 'mako_plan_practice_monthly',
        status: 'past_due',
        current_period_end: '2026-12-28T00:00:00.000Z',
        cancel_at_period_end: true,
        scheduled_lookup_key: 'mako_plan_intensive_monthly',
      },
    ])

    const found = await new SubscriptionRepository(executor).findLiveByUser('user-1')

    expect(found).toEqual({
      ...record,
      status: 'past_due',
      cancelAtPeriodEnd: true,
      scheduledLookupKey: 'mako_plan_intensive_monthly',
    })
    expect(queries[0].text).toContain("status IN ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'paused')")
    expect(queries[0].values).toEqual(['user-1'])
  })

  it('returns null when the user has no live subscription', async function testNone() {
    const { executor } = createExecutor([])

    expect(await new SubscriptionRepository(executor).findLiveByUser('user-1')).toBeNull()
  })
})

describe('isLiveSubscriptionConflict', function conflictSuite() {
  it('matches a unique violation on the live index', function testMatch() {
    expect(isLiveSubscriptionConflict({ code: '23505', constraint: 'idx_stripe_subscriptions_live_user' })).toBe(true)
  })

  it('matches a unique violation from a driver that omits the constraint name', function testNoConstraint() {
    expect(isLiveSubscriptionConflict({ code: '23505' })).toBe(true)
  })

  it('rejects other errors and other constraints', function testReject() {
    expect(isLiveSubscriptionConflict({ code: '23505', constraint: 'stripe_subscriptions_pkey' })).toBe(false)
    expect(isLiveSubscriptionConflict({ code: '57P01' })).toBe(false)
    expect(isLiveSubscriptionConflict(new Error('boom'))).toBe(false)
    expect(isLiveSubscriptionConflict(null)).toBe(false)
  })
})
