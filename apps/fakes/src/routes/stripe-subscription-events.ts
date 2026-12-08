import { jsonResponse } from '../http.ts'
import { isNonEmptyString, postSignedEvent } from './stripe-webhook.ts'

const INVOICE_PAID_PATH = '/stripe/invoice-paid'
const SUBSCRIPTION_UPDATED_PATH = '/stripe/subscription-updated'
const SECONDS_PER_MONTH = 30 * 24 * 60 * 60

type InvoicePaidRequest = {
  invoice_id?: unknown
  subscription_id?: unknown
  user_id?: unknown
  customer_id?: unknown
  lookup_key?: unknown
  amount_paid?: unknown
  billing_reason?: unknown
}

type SubscriptionUpdatedRequest = {
  subscription_id?: unknown
  user_id?: unknown
  customer_id?: unknown
  lookup_key?: unknown
  status?: unknown
  current_period_end?: unknown
  cancel_at_period_end?: unknown
}

const eventEnvelope = (type: string, object: unknown) => ({
  id: `evt_fake_${crypto.randomUUID().replaceAll('-', '')}`,
  object: 'event',
  api_version: '2025-01-27.acacia',
  created: Math.floor(Date.now() / 1000),
  livemode: false,
  type,
  data: { object },
})

/** The price the fakes cannot look up on Stripe, embedded expanded so the backend can read its lookup key. */
const fakePrice = (lookupKey: string) => ({
  id: `price_fake_${lookupKey}`,
  object: 'price',
  lookup_key: lookupKey,
})

/**
 * A paid subscription invoice in the dahlia shape: the line's price sits at
 * `pricing.price_details.price`, the line parent is `subscription_item_details`,
 * and the subscription (with its user metadata) hangs off `parent.subscription_details`.
 * The backend trusts it only when `STRIPE_API_BASE_URL` is set.
 */
export const buildInvoicePaidEvent = (input: {
  invoiceId: string
  subscriptionId: string
  userId: string
  customerId: string
  lookupKey: string
  amountPaid: number
  billingReason: string
}) => {
  const now = Math.floor(Date.now() / 1000)
  return eventEnvelope('invoice.paid', {
    id: input.invoiceId,
    object: 'invoice',
    status: 'paid',
    billing_reason: input.billingReason,
    customer: input.customerId,
    currency: 'usd',
    amount_paid: input.amountPaid,
    amount_due: input.amountPaid,
    attempt_count: 1,
    parent: {
      type: 'subscription_details',
      quote_details: null,
      subscription_details: {
        subscription: input.subscriptionId,
        metadata: { user_id: input.userId, lookup_key: input.lookupKey, kind: 'subscription_plan' },
      },
    },
    lines: {
      object: 'list',
      has_more: false,
      data: [
        {
          id: `il_fake_${input.invoiceId}`,
          object: 'line_item',
          amount: input.amountPaid,
          currency: 'usd',
          period: { start: now, end: now + SECONDS_PER_MONTH },
          parent: {
            type: 'subscription_item_details',
            invoice_item_details: null,
            subscription_item_details: {
              subscription: input.subscriptionId,
              subscription_item: `si_fake_${input.subscriptionId}`,
              proration: false,
            },
          },
          pricing: {
            type: 'price_details',
            unit_amount_decimal: String(input.amountPaid),
            price_details: { price: fakePrice(input.lookupKey), product: `prod_fake_${input.lookupKey}` },
          },
        },
      ],
    },
  })
}

/** A `customer.subscription.updated` event whose subscription carries the period end on its item, as dahlia does. */
export const buildSubscriptionUpdatedEvent = (input: {
  subscriptionId: string
  userId: string
  customerId: string
  lookupKey: string
  status: string
  currentPeriodEnd: number
  cancelAtPeriodEnd: boolean
}) =>
  eventEnvelope('customer.subscription.updated', {
    id: input.subscriptionId,
    object: 'subscription',
    status: input.status,
    customer: input.customerId,
    cancel_at_period_end: input.cancelAtPeriodEnd,
    schedule: null,
    metadata: { user_id: input.userId, lookup_key: input.lookupKey, kind: 'subscription_plan' },
    items: {
      object: 'list',
      has_more: false,
      data: [
        {
          id: `si_fake_${input.subscriptionId}`,
          object: 'subscription_item',
          quantity: 1,
          current_period_start: input.currentPeriodEnd - SECONDS_PER_MONTH,
          current_period_end: input.currentPeriodEnd,
          price: fakePrice(input.lookupKey),
        },
      ],
    },
  })

/**
 * POST /stripe/invoice-paid builds a signed `invoice.paid` event for a
 * subscription invoice and posts it to the backend webhook route.
 */
export const handleStripeInvoicePaid = async (request: Request, path: string): Promise<Response | null> => {
  if (request.method !== 'POST' || path !== INVOICE_PAID_PATH) return null

  const body = (await request.json().catch(() => ({}))) as InvoicePaidRequest

  if (
    !isNonEmptyString(body.invoice_id) ||
    !isNonEmptyString(body.subscription_id) ||
    !isNonEmptyString(body.user_id) ||
    !isNonEmptyString(body.customer_id) ||
    !isNonEmptyString(body.lookup_key) ||
    !isNonEmptyString(body.billing_reason) ||
    !Number.isInteger(body.amount_paid) ||
    (body.amount_paid as number) < 0
  ) {
    return jsonResponse(
      {
        error:
          'invoice_id, subscription_id, user_id, customer_id, lookup_key, billing_reason and a non-negative integer amount_paid are required.',
      },
      400,
    )
  }

  return postSignedEvent(
    JSON.stringify(
      buildInvoicePaidEvent({
        invoiceId: body.invoice_id,
        subscriptionId: body.subscription_id,
        userId: body.user_id,
        customerId: body.customer_id,
        lookupKey: body.lookup_key,
        amountPaid: body.amount_paid as number,
        billingReason: body.billing_reason,
      }),
    ),
  )
}

/**
 * POST /stripe/subscription-updated builds a signed `customer.subscription.updated`
 * event and posts it to the backend webhook route.
 */
export const handleStripeSubscriptionUpdated = async (request: Request, path: string): Promise<Response | null> => {
  if (request.method !== 'POST' || path !== SUBSCRIPTION_UPDATED_PATH) return null

  const body = (await request.json().catch(() => ({}))) as SubscriptionUpdatedRequest

  if (
    !isNonEmptyString(body.subscription_id) ||
    !isNonEmptyString(body.user_id) ||
    !isNonEmptyString(body.customer_id) ||
    !isNonEmptyString(body.lookup_key) ||
    !isNonEmptyString(body.status) ||
    !Number.isInteger(body.current_period_end) ||
    (body.current_period_end as number) <= 0 ||
    typeof body.cancel_at_period_end !== 'boolean'
  ) {
    return jsonResponse(
      {
        error:
          'subscription_id, user_id, customer_id, lookup_key, status, a positive integer current_period_end (unix seconds) and a boolean cancel_at_period_end are required.',
      },
      400,
    )
  }

  return postSignedEvent(
    JSON.stringify(
      buildSubscriptionUpdatedEvent({
        subscriptionId: body.subscription_id,
        userId: body.user_id,
        customerId: body.customer_id,
        lookupKey: body.lookup_key,
        status: body.status,
        currentPeriodEnd: body.current_period_end as number,
        cancelAtPeriodEnd: body.cancel_at_period_end,
      }),
    ),
  )
}
