import { InvoiceFulfillment, SubscriptionSync, createStripeClient } from '@mako/shared-backend'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleRequest } from '../app.ts'
import { buildInvoicePaidEvent, buildSubscriptionUpdatedEvent } from './stripe-subscription-events.ts'

const SECRET = 'whsec_test_secret'
const stripe = createStripeClient('sk_test_x')
const PERIOD_END = 1798416000

type Sent = { url: string; signature: string; payload: string }

const captureBackend = (status = 200) => {
  const sent: Sent[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, signature: (init.headers as Record<string, string>)['stripe-signature'], payload: init.body as string })
    return new Response('{"received":true}', { status })
  })
  return sent
}

const post = (path: string, body: unknown) =>
  handleRequest(new Request(`http://fakes.test${path}`, { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET)
  vi.stubEnv('FAKES_BACKEND_URL', 'http://backend.test')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('signed invoice-paid webhook', () => {
  const body = {
    invoice_id: 'in_local_1',
    subscription_id: 'sub_local_1',
    user_id: 'u1',
    customer_id: 'cus_local_1',
    lookup_key: 'mako_plan_practice_monthly',
    amount_paid: 1500,
    billing_reason: 'subscription_create',
  }

  it('posts a verifiable dahlia-shaped invoice.paid with the embedded price and subscription', async () => {
    const sent = captureBackend()

    const response = await post('/stripe/invoice-paid', body)

    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('http://backend.test/api/payments/webhook')
    const event = await stripe.webhooks.constructEventAsync(sent[0].payload, sent[0].signature, SECRET)
    expect(event.type).toBe('invoice.paid')
    expect(event.data.object).toMatchObject({
      id: 'in_local_1',
      billing_reason: 'subscription_create',
      customer: 'cus_local_1',
      currency: 'usd',
      amount_paid: 1500,
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_local_1', metadata: { user_id: 'u1' } } },
      lines: {
        has_more: false,
        data: [
          {
            parent: { type: 'subscription_item_details', subscription_item_details: { subscription: 'sub_local_1' } },
            pricing: { price_details: { price: { id: 'price_fake_mako_plan_practice_monthly', lookup_key: 'mako_plan_practice_monthly' } } },
          },
        ],
      },
    })
  })

  it('rejects a missing field, a negative amount or a non-integer amount without calling the backend', async () => {
    vi.stubGlobal('fetch', vi.fn())

    expect((await post('/stripe/invoice-paid', { ...body, invoice_id: undefined })).status).toBe(400)
    expect((await post('/stripe/invoice-paid', { ...body, billing_reason: '' })).status).toBe(400)
    expect((await post('/stripe/invoice-paid', { ...body, amount_paid: -1 })).status).toBe(400)
    expect((await post('/stripe/invoice-paid', { ...body, amount_paid: 15.5 })).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('surfaces a backend rejection as 502', async () => {
    captureBackend(500)

    expect((await post('/stripe/invoice-paid', body)).status).toBe(502)
  })
})

describe('signed subscription-updated webhook', () => {
  const body = {
    subscription_id: 'sub_local_1',
    user_id: 'u1',
    customer_id: 'cus_local_1',
    lookup_key: 'mako_plan_practice_monthly',
    status: 'past_due',
    current_period_end: PERIOD_END,
    cancel_at_period_end: true,
  }

  it('posts a verifiable customer.subscription.updated with the period end on the item', async () => {
    const sent = captureBackend()

    const response = await post('/stripe/subscription-updated', body)

    expect(response.status).toBe(200)
    const event = await stripe.webhooks.constructEventAsync(sent[0].payload, sent[0].signature, SECRET)
    expect(event.type).toBe('customer.subscription.updated')
    expect(event.data.object).toMatchObject({
      id: 'sub_local_1',
      status: 'past_due',
      customer: 'cus_local_1',
      cancel_at_period_end: true,
      metadata: { user_id: 'u1' },
      items: { data: [{ current_period_end: PERIOD_END, price: { lookup_key: 'mako_plan_practice_monthly' } }] },
    })
  })

  it('rejects a missing field, a non-boolean cancel flag or a bad period end', async () => {
    vi.stubGlobal('fetch', vi.fn())

    expect((await post('/stripe/subscription-updated', { ...body, status: undefined })).status).toBe(400)
    expect((await post('/stripe/subscription-updated', { ...body, cancel_at_period_end: 'yes' })).status).toBe(400)
    expect((await post('/stripe/subscription-updated', { ...body, current_period_end: 0 })).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('event shapes against the backend handlers (trust seam on)', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const failingStripe = new Proxy({}, { get: () => { throw new Error('Stripe must not be called') } }) as never

  it('invoice.paid grants the plan credits without calling Stripe', async () => {
    const grantCredits = vi.fn().mockResolvedValue({})
    const fulfillment = new InvoiceFulfillment(
      failingStripe,
      { grantCredits } as never,
      { findUserIdByStripeCustomerId: async () => 'u1' },
      logger,
      true,
    )
    const event = buildInvoicePaidEvent({
      invoiceId: 'in_1',
      subscriptionId: 'sub_1',
      userId: 'u1',
      customerId: 'cus_1',
      lookupKey: 'mako_plan_practice_monthly',
      amountPaid: 1500,
      billingReason: 'subscription_create',
    })

    expect(await fulfillment.fulfill(event.data.object as never)).toBe('granted')
    expect(grantCredits).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', amount: 1500, stripeSourceId: 'in_1', sourceType: 'invoice' }))
  })

  it('customer.subscription.updated upserts the stored row without calling Stripe', async () => {
    const upsert = vi.fn()
    const sync = new SubscriptionSync(
      failingStripe,
      { findUserIdByStripeCustomerId: async () => 'u1' },
      { upsert, findLiveByUser: vi.fn() },
      logger,
      true,
    )

    await sync.syncFromEvent(
      buildSubscriptionUpdatedEvent({
        subscriptionId: 'sub_1',
        userId: 'u1',
        customerId: 'cus_1',
        lookupKey: 'mako_plan_practice_monthly',
        status: 'active',
        currentPeriodEnd: PERIOD_END,
        cancelAtPeriodEnd: false,
      }) as never,
    )

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sub_1', userId: 'u1', status: 'active', currentPeriodEnd: new Date(PERIOD_END * 1000) }),
    )
  })
})
