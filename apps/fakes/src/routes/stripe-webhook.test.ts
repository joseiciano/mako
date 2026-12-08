import { createStripeClient } from '@mako/shared-backend'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleRequest } from '../app.ts'
import { signStripePayload } from './stripe-webhook.ts'

const SECRET = 'whsec_test_secret'
const stripe = createStripeClient('sk_test_x')

const send = (body: unknown) =>
  handleRequest(
    new Request('http://fakes.test/stripe/payment-succeeded', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  )

beforeEach(() => {
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET)
  vi.stubEnv('FAKES_BACKEND_URL', 'http://backend.test')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('signed payment-success webhook', () => {
  it('posts an event the backend verifier accepts, with the learner and package in metadata', async () => {
    const sent: { url: string; signature: string; payload: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({
        url,
        signature: (init.headers as Record<string, string>)['stripe-signature'],
        payload: init.body as string,
      })
      return new Response('{"received":true}', { status: 200 })
    })

    const response = await send({ payment_intent_id: 'pi_1', user_id: 'u1', package_id: 'credits_5', amount_cents: 2500 })

    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('http://backend.test/api/payments/webhook')

    const event = await stripe.webhooks.constructEventAsync(sent[0].payload, sent[0].signature, SECRET)
    expect(event.type).toBe('payment_intent.succeeded')
    expect(event.data.object).toMatchObject({
      id: 'pi_1',
      amount_received: 2500,
      metadata: { package_id: 'credits_5', user_id: 'u1' },
    })
  })

  it('produces a signature the backend verifier rejects under another secret or a changed body', async () => {
    const payload = '{"id":"evt_1"}'
    const signature = signStripePayload(payload, SECRET, Math.floor(Date.now() / 1000))

    await expect(stripe.webhooks.constructEventAsync(payload, signature, 'whsec_other')).rejects.toThrow()
    await expect(stripe.webhooks.constructEventAsync(`${payload} `, signature, SECRET)).rejects.toThrow()
  })

  it('surfaces a backend rejection as 502', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"bad"}', { status: 400 }))

    const response = await send({ payment_intent_id: 'pi_1', user_id: 'u1', package_id: 'credits_5', amount_cents: 2500 })

    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({ backend_status: 400 })
  })

  it('answers 502 when the backend is unreachable', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('connect ECONNREFUSED')
    })

    const response = await send({ payment_intent_id: 'pi_1', user_id: 'u1', package_id: 'credits_5', amount_cents: 2500 })

    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({ error: 'backend unreachable' })
  })

  it('rejects a request missing the learner, package or amount', async () => {
    vi.stubGlobal('fetch', vi.fn())

    expect((await send({ payment_intent_id: 'pi_1', user_id: 'u1', package_id: 'credits_5' })).status).toBe(400)
    expect((await send({ package_id: 'credits_5', amount_cents: 2500 })).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('signed checkout-completed webhook', () => {
  const sendCheckout = (body: unknown) =>
    handleRequest(
      new Request('http://fakes.test/stripe/checkout-completed', { method: 'POST', body: JSON.stringify(body) }),
    )

  it('posts a signed checkout.session.completed with embedded line items the backend verifier accepts', async () => {
    const sent: { url: string; signature: string; payload: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({
        url,
        signature: (init.headers as Record<string, string>)['stripe-signature'],
        payload: init.body as string,
      })
      return new Response('{"received":true}', { status: 200 })
    })

    const response = await sendCheckout({ session_id: 'cs_local_1', user_id: 'u1', lookup_key: 'mako_credits_5', amount_cents: 2500 })

    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('http://backend.test/api/payments/webhook')
    const event = await stripe.webhooks.constructEventAsync(sent[0].payload, sent[0].signature, SECRET)
    expect(event.type).toBe('checkout.session.completed')
    expect(event.data.object).toMatchObject({
      id: 'cs_local_1',
      mode: 'payment',
      payment_status: 'paid',
      client_reference_id: 'u1',
      amount_total: 2500,
      currency: 'usd',
      metadata: { user_id: 'u1', lookup_key: 'mako_credits_5', kind: 'credit_pack' },
      line_items: { data: [{ price: { lookup_key: 'mako_credits_5' }, quantity: 1 }] },
    })
  })

  it('rejects a request missing the session, learner, key or amount', async () => {
    vi.stubGlobal('fetch', vi.fn())

    expect((await sendCheckout({ session_id: 'cs_local_1', user_id: 'u1', lookup_key: 'mako_credits_5' })).status).toBe(400)
    expect((await sendCheckout({ user_id: 'u1', lookup_key: 'mako_credits_5', amount_cents: 2500 })).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('surfaces a backend rejection as 502', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"bad"}', { status: 500 }))

    const response = await sendCheckout({ session_id: 'cs_local_1', user_id: 'u1', lookup_key: 'mako_credits_5', amount_cents: 2500 })

    expect(response.status).toBe(502)
  })
})
