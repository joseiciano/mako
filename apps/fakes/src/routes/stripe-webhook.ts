import { createHmac } from 'node:crypto'
import { jsonResponse } from '../http.ts'

const SEND_PATH = '/stripe/payment-succeeded'
const CHECKOUT_PATH = '/stripe/checkout-completed'
const BACKEND_WEBHOOK_PATH = '/api/payments/webhook'
const DEFAULT_WEBHOOK_SECRET = 'whsec_placeholder'
const DEFAULT_BACKEND_URL = 'http://workers:8787'

type SendRequest = {
  payment_intent_id?: unknown
  package_id?: unknown
  user_id?: unknown
  amount_cents?: unknown
}

/** Stripe signing scheme: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<payload>">`. */
export const signStripePayload = (payload: string, secret: string, timestamp: number): string => {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex')
  return `t=${timestamp},v1=${digest}`
}

export const buildPaymentSucceededEvent = (input: {
  paymentIntentId: string
  packageId: string
  userId: string
  amountCents: number
}) => ({
  id: `evt_fake_${crypto.randomUUID().replaceAll('-', '')}`,
  object: 'event',
  api_version: '2025-01-27.acacia',
  created: Math.floor(Date.now() / 1000),
  livemode: false,
  type: 'payment_intent.succeeded',
  data: {
    object: {
      id: input.paymentIntentId,
      object: 'payment_intent',
      amount: input.amountCents,
      amount_received: input.amountCents,
      currency: 'usd',
      status: 'succeeded',
      metadata: { package_id: input.packageId, user_id: input.userId },
    },
  },
})

type CheckoutRequest = {
  session_id?: unknown
  user_id?: unknown
  lookup_key?: unknown
  amount_cents?: unknown
}

/** A paid payment-mode session with embedded line items, which the backend trusts only when `STRIPE_API_BASE_URL` is set. */
export const buildCheckoutCompletedEvent = (input: {
  sessionId: string
  userId: string
  lookupKey: string
  amountCents: number
}) => ({
  id: `evt_fake_${crypto.randomUUID().replaceAll('-', '')}`,
  object: 'event',
  api_version: '2025-01-27.acacia',
  created: Math.floor(Date.now() / 1000),
  livemode: false,
  type: 'checkout.session.completed',
  data: {
    object: {
      id: input.sessionId,
      object: 'checkout.session',
      mode: 'payment',
      status: 'complete',
      payment_status: 'paid',
      client_reference_id: input.userId,
      customer: `cus_fake_${input.userId}`,
      payment_intent: `pi_fake_${input.sessionId}`,
      amount_total: input.amountCents,
      currency: 'usd',
      metadata: { user_id: input.userId, lookup_key: input.lookupKey, kind: 'credit_pack' },
      line_items: {
        object: 'list',
        data: [{ object: 'item', quantity: 1, amount_total: input.amountCents, currency: 'usd', price: { lookup_key: input.lookupKey } }],
      },
    },
  },
})

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0

/** Signs the payload with the local webhook secret and posts it to the backend webhook route. */
export const postSignedEvent = async (payload: string): Promise<Response> => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET || DEFAULT_WEBHOOK_SECRET
  const backendUrl = (process.env.FAKES_BACKEND_URL || DEFAULT_BACKEND_URL).replace(/\/+$/, '')
  let backendResponse: Response
  try {
    backendResponse = await fetch(`${backendUrl}${BACKEND_WEBHOOK_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signStripePayload(payload, secret, Math.floor(Date.now() / 1000)),
      },
      body: payload,
    })
  } catch (error) {
    return jsonResponse(
      { error: 'backend unreachable', detail: error instanceof Error ? error.message : String(error) },
      502,
    )
  }

  return jsonResponse(
    { backend_status: backendResponse.status, backend_body: await backendResponse.text() },
    backendResponse.ok ? 200 : 502,
  )
}

/**
 * POST /stripe/payment-succeeded builds a `payment_intent.succeeded` event for
 * the given payment intent, learner, package and amount, signs it with the local webhook secret and posts it
 * to the backend webhook route, returning the backend's answer.
 */
export const handleStripeWebhook = async (request: Request, path: string): Promise<Response | null> => {
  if (request.method !== 'POST' || path !== SEND_PATH) return null

  const body = (await request.json().catch(() => ({}))) as SendRequest

  if (
    !isNonEmptyString(body.payment_intent_id) ||
    !isNonEmptyString(body.user_id) ||
    !isNonEmptyString(body.package_id) ||
    !Number.isInteger(body.amount_cents) ||
    (body.amount_cents as number) <= 0
  ) {
    return jsonResponse(
      { error: 'payment_intent_id, user_id, package_id and a positive integer amount_cents are required.' },
      400,
    )
  }

  const payload = JSON.stringify(
    buildPaymentSucceededEvent({
      paymentIntentId: body.payment_intent_id,
      packageId: body.package_id,
      userId: body.user_id,
      amountCents: body.amount_cents as number,
    }),
  )
  return postSignedEvent(payload)
}

/**
 * POST /stripe/checkout-completed builds a signed `checkout.session.completed`
 * event for the given session, learner, catalog lookup key and amount and posts
 * it to the backend webhook route, returning the backend's answer.
 */
export const handleStripeCheckoutCompleted = async (request: Request, path: string): Promise<Response | null> => {
  if (request.method !== 'POST' || path !== CHECKOUT_PATH) return null

  const body = (await request.json().catch(() => ({}))) as CheckoutRequest

  if (
    !isNonEmptyString(body.session_id) ||
    !isNonEmptyString(body.user_id) ||
    !isNonEmptyString(body.lookup_key) ||
    !Number.isInteger(body.amount_cents) ||
    (body.amount_cents as number) <= 0
  ) {
    return jsonResponse(
      { error: 'session_id, user_id, lookup_key and a positive integer amount_cents are required.' },
      400,
    )
  }

  return postSignedEvent(
    JSON.stringify(
      buildCheckoutCompletedEvent({
        sessionId: body.session_id,
        userId: body.user_id,
        lookupKey: body.lookup_key,
        amountCents: body.amount_cents as number,
      }),
    ),
  )
}
