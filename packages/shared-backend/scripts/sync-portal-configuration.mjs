// Create-or-update of the one Mako-managed Stripe Customer Portal configuration.
// Found by metadata.mako_managed = 'true' (the list API cannot filter by metadata).
// is_default is read-only in the API, so portal sessions must pass this id explicitly.
// Never deletes or deactivates anything.

const MANAGED_METADATA = { mako_managed: 'true' }
const CANCELLATION_REASONS = [
  'customer_service',
  'low_quality',
  'missing_features',
  'other',
  'switched_service',
  'too_complex',
  'too_expensive',
  'unused',
]

export function assertFrontendOrigin(value) {
  const raw = value?.trim()
  if (!raw) {
    throw new Error('FRONTEND_ORIGIN is not set. Set it to the public frontend origin, e.g. http://localhost:3000.')
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('FRONTEND_ORIGIN must be an http(s) origin, e.g. http://localhost:3000.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('FRONTEND_ORIGIN must be an http(s) origin, e.g. http://localhost:3000.')
  }
  return url.origin
}

async function findActivePriceId(stripe, lookupKey) {
  const { data } = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })
  if (!data[0]) {
    throw new Error(`No active Stripe price for ${lookupKey}.`)
  }
  return data[0].id
}

async function buildDesiredConfiguration({ stripe, plans, frontendOrigin }) {
  const products = []
  for (const item of plans) {
    products.push({ product: item.lookup_key, prices: [await findActivePriceId(stripe, item.lookup_key)] })
  }
  return {
    name: 'Mako managed portal',
    business_profile: { headline: 'Manage your Mako plan' },
    default_return_url: `${frontendOrigin}/billing`,
    metadata: MANAGED_METADATA,
    features: {
      customer_update: { enabled: true, allowed_updates: ['email'] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: {
        enabled: true,
        mode: 'at_period_end',
        cancellation_reason: { enabled: true, options: CANCELLATION_REASONS },
      },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        proration_behavior: 'none',
        products,
        schedule_at_period_end: { conditions: [{ type: 'decreasing_item_amount' }] },
      },
    },
  }
}

function sorted(values) {
  return [...(values ?? [])].sort()
}

// The fields this script manages, in one comparable shape for desired params and a retrieved configuration.
function managedView(config) {
  const features = config.features ?? {}
  const update = features.subscription_update ?? {}
  const cancel = features.subscription_cancel ?? {}
  return {
    headline: config.business_profile?.headline ?? null,
    default_return_url: config.default_return_url ?? null,
    customer_update: { enabled: Boolean(features.customer_update?.enabled), allowed_updates: sorted(features.customer_update?.allowed_updates) },
    invoice_history: Boolean(features.invoice_history?.enabled),
    payment_method_update: Boolean(features.payment_method_update?.enabled),
    subscription_cancel: {
      enabled: Boolean(cancel.enabled),
      mode: cancel.mode ?? null,
      reasons_enabled: Boolean(cancel.cancellation_reason?.enabled),
      reasons: sorted(cancel.cancellation_reason?.options),
    },
    subscription_update: {
      enabled: Boolean(update.enabled),
      default_allowed_updates: sorted(update.default_allowed_updates),
      proration_behavior: update.proration_behavior ?? null,
      conditions: sorted((update.schedule_at_period_end?.conditions ?? []).map(function type(c) { return c.type })),
      products: (update.products ?? [])
        .map(function view(p) { return { product: p.product, prices: sorted(p.prices) } })
        .sort(function byProduct(a, b) { return a.product.localeCompare(b.product) }),
    },
  }
}

async function findManagedConfiguration(stripe) {
  let startingAfter
  for (;;) {
    const page = await stripe.billingPortal.configurations.list({
      active: true,
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    })
    const found = page.data.find(function managed(c) { return c.metadata?.mako_managed === 'true' })
    if (found) {
      return found
    }
    if (!page.has_more || page.data.length === 0) {
      return undefined
    }
    startingAfter = page.data[page.data.length - 1].id
  }
}

export async function syncPortalConfiguration({ stripe, plans, frontendOrigin }) {
  const desired = await buildDesiredConfiguration({ stripe, plans, frontendOrigin })
  const existing = await findManagedConfiguration(stripe)

  if (!existing) {
    const created = await stripe.billingPortal.configurations.create(desired, {
      idempotencyKey: 'catalog-portal-configuration-mako-managed',
    })
    return [`created portal configuration ${created.id}`]
  }

  if (JSON.stringify(managedView(existing)) === JSON.stringify(managedView(desired))) {
    return []
  }
  await stripe.billingPortal.configurations.update(existing.id, desired)
  return [`updated portal configuration ${existing.id}`]
}
