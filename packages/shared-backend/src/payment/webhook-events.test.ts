import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import type { CreditService } from '../credit/credit-service'
import { PaymentService } from './payment-service'
import { STRIPE_WEBHOOK_EVENTS } from './webhook-events'

type Probe = { reached: () => number; service: PaymentService; deliver: (type: string) => Promise<void> }

function eventPayload(type: string): unknown {
  const object = type.startsWith('checkout.session.')
    ? { id: 'cs_1', mode: type === 'checkout.session.completed' ? 'subscription' : 'payment', subscription: 'sub_1', payment_status: 'paid' }
    : { id: 'obj_1', metadata: {} }
  return { type, data: { object } }
}

function createProbe(): Probe {
  const calls = vi.fn()
  const stripe = {
    webhooks: { constructEventAsync: vi.fn() },
    checkout: { sessions: { retrieve: vi.fn(async function retrieve() { calls(); return { id: 'cs_1', payment_status: 'unpaid' } }) } },
  } as unknown as Stripe
  const creditService = { grantCredits: vi.fn(function grant() { calls() }) } as unknown as CreditService
  const logger = { info: calls, warn: calls, error: calls }
  const service = new PaymentService(stripe, creditService, [], logger, {
    subscriptionSync: { syncFromEvent: vi.fn(async function sync() { calls() }), syncSubscription: vi.fn(async function sync() { calls() }) },
    invoiceFulfillment: { fulfill: vi.fn(async function fulfill() { calls() }), recordPaymentFailure: vi.fn(async function fail() { calls() }) },
  } as never)
  return {
    service,
    reached: function reached() { return calls.mock.calls.length },
    deliver: async function deliver(type: string) {
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(eventPayload(type) as Stripe.Event)
      await service.handleWebhook('raw', 'sig', 'whsec')
    },
  }
}

describe('STRIPE_WEBHOOK_EVENTS', function webhookEventsSuite() {
  it('has no duplicates', function testUnique() {
    expect(new Set(STRIPE_WEBHOOK_EVENTS).size).toBe(STRIPE_WEBHOOK_EVENTS.length)
  })

  it.each([...STRIPE_WEBHOOK_EVENTS])('dispatcher reaches a handler for listed event %s', async function testListed(type) {
    const probe = createProbe()
    await probe.deliver(type)
    expect(probe.reached()).toBeGreaterThan(0)
  })

  it.each([
    'customer.created',
    'customer.updated',
    'charge.succeeded',
    'invoice.created',
    'invoice.finalized',
    'checkout.session.expired',
    'customer.subscription.trial_will_end',
    'subscription_schedule.completed',
    'payment_intent.created',
  ])('dispatcher ignores %s, which is not listed', async function testUnlisted(type) {
    expect(STRIPE_WEBHOOK_EVENTS).not.toContain(type)
    const probe = createProbe()
    await probe.deliver(type)
    expect(probe.reached()).toBe(0)
  })

  it('lists every event type literal named in the dispatcher sources', function testSourceLiterals() {
    const files = ['payment-service.ts', 'subscription-sync.ts']
    const pattern = /'((?:checkout\.session|payment_intent|invoice|customer\.subscription|subscription_schedule)\.[a-z_]+)'/g
    const named = new Set<string>()
    for (const file of files) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
      for (const match of source.matchAll(pattern)) {
        named.add(match[1])
      }
    }
    const handled = [...named].filter(function isEventType(name) {
      return !/^(checkout\.session\.(awaiting_async_payment|subscription_missing)|payment_intent\.succeeded\.[a-z_]+)$/.test(name)
    })
    expect(handled.length).toBeGreaterThan(0)
    for (const type of handled) {
      expect(STRIPE_WEBHOOK_EVENTS, `dispatcher names ${type}`).toContain(type)
    }
  })
})
