import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { CheckoutService } from './checkout-service'
import { listCreditPackages } from './credit-packages'
import { registerPaymentController } from './payment-controller'
import type { PaymentService } from './payment-service'
import type { PortalService } from './portal-service'
import type { SubscriptionService } from './subscription-service'
import {
  CatalogPriceMissingError,
  CheckoutConfigurationError,
  CheckoutSessionNotFoundError,
  NoStripeCustomerError,
  PaymentPackageNotFoundError,
  PaymentWebhookSignatureError,
  PortalConfigurationMissingError,
  SubscriptionExistsError,
  type AccountSession,
} from './types'

const session = { userId: 'user-1' } as unknown as AccountSession

function setup(resolved: AccountSession | null = session) {
  const createCheckoutSession = vi.fn().mockResolvedValue({ client_secret: 'cs_secret_1' })
  const getCheckoutSessionStatus = vi.fn().mockResolvedValue({ status: 'open', payment_status: 'unpaid', fulfilled: false, mode: 'payment' })
  const getSubscription = vi.fn().mockResolvedValue(null)
  const createPortalSession = vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/session/abc' })
  const checkout = { createCheckoutSession, getCheckoutSessionStatus } as unknown as CheckoutService
  const app = new Hono<{ Bindings: Record<string, unknown> }>()
  registerPaymentController(app, {
    createService: () => ({}) as PaymentService,
    createCheckoutService: () => checkout,
    createSubscriptionService: () => ({ getSubscription }) as unknown as SubscriptionService,
    createPortalService: () => ({ createPortalSession }) as unknown as PortalService,
    resolveSession: () => resolved,
    getWebhookSecret: () => undefined,
  })
  return { app, createCheckoutSession, getCheckoutSessionStatus, getSubscription, createPortalSession }
}

function setupWithPackages() {
  const app = new Hono<{ Bindings: Record<string, unknown> }>()
  registerPaymentController(app, {
    createService: () => ({ listPackages: listCreditPackages }) as unknown as PaymentService,
    createCheckoutService: () => ({}) as CheckoutService,
    createSubscriptionService: () => ({}) as SubscriptionService,
    createPortalService: () => ({}) as PortalService,
    resolveSession: () => session,
    getWebhookSecret: () => undefined,
  })
  return { app }
}

function post(app: Hono<{ Bindings: Record<string, unknown> }>, body: unknown) {
  return app.request('/api/payments/checkout-session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('POST /api/payments/checkout-session', function createRouteSuite() {
  it('returns the client secret for the signed-in user', async function testSuccess() {
    const { app, createCheckoutSession } = setup()

    const res = await post(app, { lookup_key: 'mako_credits_10' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ client_secret: 'cs_secret_1' })
    expect(createCheckoutSession).toHaveBeenCalledWith('user-1', 'mako_credits_10')
  })

  it('returns 401 without a session and does not call the service', async function testUnauthenticated() {
    const { app, createCheckoutSession } = setup(null)

    const res = await post(app, { lookup_key: 'mako_credits_10' })

    expect(res.status).toBe(401)
    expect(createCheckoutSession).not.toHaveBeenCalled()
  })

  it('returns 400 for malformed JSON and for a body without a lookup key', async function testBadBody() {
    const { app, createCheckoutSession } = setup()

    expect((await post(app, '{not json')).status).toBe(400)
    expect((await post(app, {})).status).toBe(400)
    expect(createCheckoutSession).not.toHaveBeenCalled()
  })

  it('returns 400 for an unknown or non-pack key', async function testUnknownKey() {
    const { app, createCheckoutSession } = setup()
    createCheckoutSession.mockRejectedValue(new PaymentPackageNotFoundError())

    expect((await post(app, { lookup_key: 'nope' })).status).toBe(400)
  })

  it('returns 409 subscription_exists when the user already has a live subscription', async function testConflict() {
    const { app, createCheckoutSession } = setup()
    createCheckoutSession.mockRejectedValue(new SubscriptionExistsError())

    const res = await post(app, { lookup_key: 'mako_plan_practice_monthly' })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'subscription_exists' })
  })

  it('returns the client secret for a plan key', async function testPlanKey() {
    const { app, createCheckoutSession } = setup()

    const res = await post(app, { lookup_key: 'mako_plan_practice_monthly' })

    expect(res.status).toBe(200)
    expect(createCheckoutSession).toHaveBeenCalledWith('user-1', 'mako_plan_practice_monthly')
  })

  it('returns 500 when the Stripe price is missing', async function testMissingPrice() {
    const { app, createCheckoutSession } = setup()
    createCheckoutSession.mockRejectedValue(new CatalogPriceMissingError('mako_credits_10'))

    const res = await post(app, { lookup_key: 'mako_credits_10' })

    expect(res.status).toBe(500)
    expect((await res.json()) as { error: string }).toEqual({ error: expect.stringContaining('mako_credits_10') })
  })

  it('returns 500 with a clear error when FRONTEND_ORIGIN is not configured', async function testMissingOrigin() {
    const { app, createCheckoutSession } = setup()
    createCheckoutSession.mockRejectedValue(
      new CheckoutConfigurationError('FRONTEND_ORIGIN is not configured; cannot build the checkout return URL.'),
    )

    const res = await post(app, { lookup_key: 'mako_credits_10' })

    expect(res.status).toBe(500)
    expect((await res.json()) as { error: string }).toEqual({ error: expect.stringContaining('FRONTEND_ORIGIN') })
  })
})

describe('GET /api/payments/checkout-session/:id', function statusRouteSuite() {
  it('returns the status for the owner', async function testOwner() {
    const { app, getCheckoutSessionStatus } = setup()

    const res = await app.request('/api/payments/checkout-session/cs_test_1')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'open', payment_status: 'unpaid', fulfilled: false, mode: 'payment' })
    expect(getCheckoutSessionStatus).toHaveBeenCalledWith('user-1', 'cs_test_1')
  })

  it('passes the fulfilled flag through', async function testFulfilledFlag() {
    const { app, getCheckoutSessionStatus } = setup()
    getCheckoutSessionStatus.mockResolvedValue({ status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'subscription' })

    const res = await app.request('/api/payments/checkout-session/cs_test_1')

    expect(await res.json()).toEqual({ status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'subscription' })
  })

  it('returns 401 without a session', async function testUnauthenticated() {
    const { app, getCheckoutSessionStatus } = setup(null)

    const res = await app.request('/api/payments/checkout-session/cs_test_1')

    expect(res.status).toBe(401)
    expect(getCheckoutSessionStatus).not.toHaveBeenCalled()
  })

  it("returns 404 for another user's or a missing session", async function testNotFound() {
    const { app, getCheckoutSessionStatus } = setup()
    getCheckoutSessionStatus.mockRejectedValue(new CheckoutSessionNotFoundError())

    const res = await app.request('/api/payments/checkout-session/cs_test_other')

    expect(res.status).toBe(404)
  })
})

describe('POST /api/payments/webhook', function webhookRouteSuite() {
  function setupWebhook(handleWebhook: ReturnType<typeof vi.fn>) {
    const app = new Hono<{ Bindings: Record<string, unknown> }>()
    registerPaymentController(app, {
      createService: () => ({ handleWebhook }) as unknown as PaymentService,
      createCheckoutService: () => ({}) as CheckoutService,
      createSubscriptionService: () => ({}) as SubscriptionService,
      createPortalService: () => ({}) as PortalService,
      resolveSession: () => null,
      getWebhookSecret: () => 'whsec_test',
    })
    return app
  }

  const send = (app: Hono<{ Bindings: Record<string, unknown> }>) =>
    app.request('/api/payments/webhook', { method: 'POST', headers: { 'stripe-signature': 'sig' }, body: '{}' })

  it('returns 200 when the event is handled, including unfulfillable sessions that resolve', async function testAck() {
    const handleWebhook = vi.fn().mockResolvedValue(undefined)

    const res = await send(setupWebhook(handleWebhook))

    expect(res.status).toBe(200)
    expect(handleWebhook).toHaveBeenCalledWith('{}', 'sig', 'whsec_test')
  })

  it('returns 500 on a transient Stripe or database error so Stripe retries', async function testTransient() {
    const res = await send(setupWebhook(vi.fn().mockRejectedValue(new Error('db down'))))

    expect(res.status).toBe(500)
  })

  it('returns 400 for a failed signature', async function testSignature() {
    const res = await send(setupWebhook(vi.fn().mockRejectedValue(new PaymentWebhookSignatureError())))

    expect(res.status).toBe(400)
  })
})

describe('GET /api/payments/plans', function plansRouteSuite() {
  it('returns both monthly plans for a signed-in user', async function testPlans() {
    const { app } = setup()

    const res = await app.request('/api/payments/plans')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      plans: [
        { lookup_key: 'mako_plan_practice_monthly', display_name: 'Practice', amount_cents: 1500, credits_per_period: 4, interval: 'month' },
        { lookup_key: 'mako_plan_intensive_monthly', display_name: 'Intensive', amount_cents: 3600, credits_per_period: 12, interval: 'month' },
      ],
    })
  })

  it('returns 401 without a session', async function testUnauthenticated() {
    const { app } = setup(null)

    expect((await app.request('/api/payments/plans')).status).toBe(401)
  })

  it('keeps /packages packs-only', async function testPackagesUnchanged() {
    const { app } = setupWithPackages()

    const res = await app.request('/api/payments/packages')
    const body = await res.json() as { packages: { package_id: string }[] }

    expect(res.status).toBe(200)
    expect(body.packages.map(function id(p) { return p.package_id })).toEqual(['mako_credits_5', 'mako_credits_10', 'mako_credits_20'])
  })
})

describe('GET /api/payments/subscription', function subscriptionRouteSuite() {
  const state = {
    lookup_key: 'mako_plan_practice_monthly',
    display_name: 'Practice',
    status: 'active',
    current_period_end: '2026-12-28T00:00:00.000Z',
    cancel_at_period_end: false,
    scheduled_lookup_key: null,
    credits_per_period: 4,
  }

  it('returns { subscription: null } when the user has none', async function testNull() {
    const { app, getSubscription } = setup()

    const res = await app.request('/api/payments/subscription')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ subscription: null })
    expect(getSubscription).toHaveBeenCalledWith('user-1')
  })

  it('returns the documented row shape', async function testRow() {
    const { app, getSubscription } = setup()
    getSubscription.mockResolvedValue(state)

    const res = await app.request('/api/payments/subscription')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ subscription: state })
  })

  it('returns 401 without a session and reads nothing', async function testUnauthenticated() {
    const { app, getSubscription } = setup(null)

    expect((await app.request('/api/payments/subscription')).status).toBe(401)
    expect(getSubscription).not.toHaveBeenCalled()
  })

  it('returns 500 when the read fails', async function testFailure() {
    const { app, getSubscription } = setup()
    getSubscription.mockRejectedValue(new Error('db down'))

    expect((await app.request('/api/payments/subscription')).status).toBe(500)
  })
})

describe('POST /api/payments/portal-session', function portalRouteSuite() {
  const request = (app: Hono<{ Bindings: Record<string, unknown> }>) =>
    app.request('/api/payments/portal-session', { method: 'POST' })

  it('returns the portal url for the session user and ignores any body', async function testSuccess() {
    const { app, createPortalSession } = setup()

    const res = await app.request('/api/payments/portal-session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user_id: 'someone-else', customer_id: 'cus_other' }),
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://billing.stripe.com/p/session/abc' })
    expect(createPortalSession).toHaveBeenCalledWith('user-1')
  })

  it('rejects an unauthenticated request with 401 and calls no service', async function testUnauthenticated() {
    const { app, createPortalSession } = setup(null)

    const res = await request(app)

    expect(res.status).toBe(401)
    expect(createPortalSession).not.toHaveBeenCalled()
  })

  it('maps a missing customer to 409 no_customer', async function testNoCustomer() {
    const { app, createPortalSession } = setup()
    createPortalSession.mockRejectedValue(new NoStripeCustomerError())

    const res = await request(app)

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'no_customer' })
  })

  it('maps a missing portal configuration and a missing FRONTEND_ORIGIN to 500', async function testConfigErrors() {
    const { app, createPortalSession } = setup()

    createPortalSession.mockRejectedValueOnce(new PortalConfigurationMissingError())
    expect((await request(app)).status).toBe(500)

    createPortalSession.mockRejectedValueOnce(new CheckoutConfigurationError('FRONTEND_ORIGIN is not configured'))
    expect((await request(app)).status).toBe(500)
  })
})
