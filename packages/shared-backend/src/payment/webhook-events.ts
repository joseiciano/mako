// Single source of truth for the Stripe events the webhook dispatcher handles.
// Keep this file free of relative imports: scripts/setup-stripe-env.mjs loads it
// directly with Node type stripping. webhook-events.test.ts fails when the
// dispatcher and this list drift apart.
export const STRIPE_WEBHOOK_EVENTS: readonly string[] = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'subscription_schedule.created',
  'subscription_schedule.updated',
  'subscription_schedule.released',
  'subscription_schedule.canceled',
]
