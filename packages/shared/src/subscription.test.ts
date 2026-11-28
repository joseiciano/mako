import { describe, expect, it } from 'vitest'
import { createPortalSessionResponseSchema, subscriptionPlanListResponseSchema, subscriptionStateResponseSchema } from './subscription'

const plan = { lookup_key: 'mako_plan_practice_monthly', display_name: 'Practice', amount_cents: 1500, credits_per_period: 4, interval: 'month' }

describe('subscriptionPlanListResponseSchema', function planSchemaSuite() {
  it('accepts a monthly plan list', function testValid() {
    expect(subscriptionPlanListResponseSchema.parse({ plans: [plan] }).plans).toHaveLength(1)
  })

  it('rejects a non-monthly interval and non-positive credits', function testInvalid() {
    expect(subscriptionPlanListResponseSchema.safeParse({ plans: [{ ...plan, interval: 'year' }] }).success).toBe(false)
    expect(subscriptionPlanListResponseSchema.safeParse({ plans: [{ ...plan, credits_per_period: 0 }] }).success).toBe(false)
  })
})

describe('subscriptionStateResponseSchema', function stateSchemaSuite() {
  const state = {
    lookup_key: 'mako_plan_practice_monthly',
    display_name: 'Practice',
    status: 'active',
    current_period_end: '2026-12-28T00:00:00.000Z',
    cancel_at_period_end: false,
    scheduled_lookup_key: null,
    credits_per_period: 4,
  }

  it('accepts no subscription', function testNull() {
    expect(subscriptionStateResponseSchema.parse({ subscription: null })).toEqual({ subscription: null })
  })

  it('accepts the documented row shape', function testShape() {
    expect(subscriptionStateResponseSchema.parse({ subscription: state }).subscription).toEqual(state)
    expect(subscriptionStateResponseSchema.parse({ subscription: { ...state, scheduled_lookup_key: 'mako_plan_intensive_monthly' } }).subscription?.scheduled_lookup_key).toBe('mako_plan_intensive_monthly')
  })

  it('rejects an unknown status and a non-ISO period end', function testInvalid() {
    expect(subscriptionStateResponseSchema.safeParse({ subscription: { ...state, status: 'weird' } }).success).toBe(false)
    expect(subscriptionStateResponseSchema.safeParse({ subscription: { ...state, current_period_end: 'tomorrow' } }).success).toBe(false)
  })
})

describe('createPortalSessionResponseSchema', function portalSchemaSuite() {
  it('accepts a url and rejects a missing or non-url value', function testPortal() {
    expect(createPortalSessionResponseSchema.parse({ url: 'https://billing.stripe.com/p/session/abc' }).url).toContain('billing.stripe.com')
    expect(createPortalSessionResponseSchema.safeParse({}).success).toBe(false)
    expect(createPortalSessionResponseSchema.safeParse({ url: 'not a url' }).success).toBe(false)
  })

  it('rejects any url that is not https', function testPortalProtocol() {
    expect(createPortalSessionResponseSchema.safeParse({ url: 'http://billing.stripe.com/p/session/abc' }).success).toBe(false)
    expect(createPortalSessionResponseSchema.safeParse({ url: 'javascript:alert(1)' }).success).toBe(false)
  })
})
