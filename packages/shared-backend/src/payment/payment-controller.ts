import {
  checkoutSessionStatusResponseSchema,
  createCheckoutSessionRequestSchema,
  createCheckoutSessionResponseSchema,
  createPortalSessionResponseSchema,
  creditPackageListResponseSchema,
  subscriptionPlanListResponseSchema,
  subscriptionStateResponseSchema,
} from '@mako/shared'
import type { Context, Hono } from 'hono'
import { ZodError } from 'zod'
import { listSubscriptionPlans } from './catalog'
import type { CheckoutService } from './checkout-service'
import type { PaymentService } from './payment-service'
import type { PortalService } from './portal-service'
import type { SubscriptionService } from './subscription-service'
import {
  CatalogPriceMissingError,
  CheckoutConfigurationError,
  CheckoutSessionNotFoundError,
  NoStripeCustomerError,
  PaymentPackageNotFoundError,
  PaymentUnauthorizedError,
  PaymentValidationError,
  PaymentWebhookSignatureError,
  PortalConfigurationMissingError,
  SubscriptionExistsError,
  type AccountSession,
} from './types'

type ControllerBindings = Record<string, unknown>

export type PaymentControllerOptions<Bindings extends ControllerBindings> = {
  createService: (context: { bindings: Bindings }) => PaymentService
  createCheckoutService: (context: { bindings: Bindings }) => CheckoutService
  createSubscriptionService: (context: { bindings: Bindings }) => SubscriptionService
  createPortalService: (context: { bindings: Bindings }) => PortalService
  resolveSession: (
    context: Context<{ Bindings: Bindings }>,
  ) => Promise<AccountSession | null> | AccountSession | null
  getWebhookSecret: (bindings: Bindings) => string | undefined
}

export function registerPaymentController<Bindings extends ControllerBindings>(
  app: Hono<{ Bindings: Bindings }>,
  options: PaymentControllerOptions<Bindings>,
): void {
  app.get('/api/payments/packages', async function getPackagesHandler(c) {
    const session = await options.resolveSession(c)
    if (!session) {
      return c.json({ error: 'Authentication is required.' }, 401)
    }
    const paymentService = options.createService({ bindings: c.env })
    try {
      const packages = paymentService.listPackages()
      return c.json(creditPackageListResponseSchema.parse({ packages }), 200)
    } catch (error) {
      return toPaymentErrorResponse(c, error)
    }
  })

  app.get('/api/payments/plans', async function getPlansHandler(c) {
    const session = await options.resolveSession(c)
    if (!session) {
      return c.json({ error: 'Authentication is required.' }, 401)
    }
    return c.json(subscriptionPlanListResponseSchema.parse({ plans: listSubscriptionPlans() }), 200)
  })

  app.get('/api/payments/subscription', async function getSubscriptionHandler(c) {
    const session = await options.resolveSession(c)
    if (!session) {
      return c.json({ error: 'Authentication is required.' }, 401)
    }
    try {
      const subscriptionService = options.createSubscriptionService({ bindings: c.env })
      const subscription = await subscriptionService.getSubscription(session.userId)
      return c.json(subscriptionStateResponseSchema.parse({ subscription }), 200)
    } catch (error) {
      return toPaymentErrorResponse(c, error)
    }
  })

  app.post('/api/payments/checkout-session', async function createCheckoutSessionHandler(c) {
    const session = await options.resolveSession(c)
    if (!session) {
      return c.json({ error: 'Authentication is required.' }, 401)
    }
    const jsonBody = await readRequestBody(c)
    if (jsonBody === null) {
      return c.json({ error: 'Request body must be valid JSON.' }, 400)
    }
    try {
      const parsedBody = createCheckoutSessionRequestSchema.parse(jsonBody)
      const checkoutService = options.createCheckoutService({ bindings: c.env })
      const result = await checkoutService.createCheckoutSession(session.userId, parsedBody.lookup_key)
      return c.json(createCheckoutSessionResponseSchema.parse(result), 200)
    } catch (error) {
      return toPaymentErrorResponse(c, error)
    }
  })

  app.get('/api/payments/checkout-session/:id', async function getCheckoutSessionHandler(c) {
    const session = await options.resolveSession(c)
    if (!session) {
      return c.json({ error: 'Authentication is required.' }, 401)
    }
    try {
      const checkoutService = options.createCheckoutService({ bindings: c.env })
      const result = await checkoutService.getCheckoutSessionStatus(session.userId, c.req.param('id'))
      return c.json(checkoutSessionStatusResponseSchema.parse(result), 200)
    } catch (error) {
      return toPaymentErrorResponse(c, error)
    }
  })

  app.post('/api/payments/portal-session', async function createPortalSessionHandler(c) {
    const session = await options.resolveSession(c)
    if (!session) {
      return c.json({ error: 'Authentication is required.' }, 401)
    }
    try {
      const portalService = options.createPortalService({ bindings: c.env })
      const result = await portalService.createPortalSession(session.userId)
      return c.json(createPortalSessionResponseSchema.parse(result), 200)
    } catch (error) {
      return toPaymentErrorResponse(c, error)
    }
  })

  app.post('/api/payments/webhook', async function webhookHandler(c) {
    const paymentService = options.createService({ bindings: c.env })
    const signature = c.req.header('stripe-signature')
    if (!signature) {
      return c.json({ error: 'Missing stripe-signature header.' }, 400)
    }
    const webhookSecret = options.getWebhookSecret(c.env)
    if (!webhookSecret) {
      return c.json({ error: 'Webhook secret is not configured.' }, 500)
    }
    const rawBody = await c.req.raw.text()
    try {
      await paymentService.handleWebhook(rawBody, signature, webhookSecret)
      return c.json({ received: true }, 200)
    } catch (error) {
      return toPaymentErrorResponse(c, error)
    }
  })
}

async function readRequestBody(context: Context): Promise<unknown | null> {
  try {
    return await context.req.json()
  } catch {
    return null
  }
}

function toPaymentErrorResponse(context: Context, error: unknown) {
  if (isZodError(error)) {
    return context.json({ error: 'Invalid request payload', details: error.issues }, 400)
  }
  if (error instanceof PaymentUnauthorizedError) {
    return context.json({ error: error.message }, 401)
  }
  if (error instanceof PaymentPackageNotFoundError) {
    return context.json({ error: error.message }, 400)
  }
  if (error instanceof PaymentValidationError) {
    return context.json({ error: error.message }, 400)
  }
  if (error instanceof PaymentWebhookSignatureError) {
    return context.json({ error: error.message }, 400)
  }
  if (error instanceof SubscriptionExistsError) {
    return context.json({ error: 'subscription_exists' }, 409)
  }
  if (error instanceof NoStripeCustomerError) {
    return context.json({ error: 'no_customer' }, 409)
  }
  if (error instanceof CheckoutSessionNotFoundError) {
    return context.json({ error: error.message }, 404)
  }
  if (
    error instanceof CatalogPriceMissingError ||
    error instanceof CheckoutConfigurationError ||
    error instanceof PortalConfigurationMissingError
  ) {
    return context.json({ error: error.message }, 500)
  }
  return context.json({ error: 'Unexpected payment error.' }, 500)
}

function isZodError(error: unknown): error is { issues: unknown[] } {
  if (error instanceof ZodError) {
    return true
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'issues' in error &&
    Array.isArray((error as Record<string, unknown>).issues)
  )
}
