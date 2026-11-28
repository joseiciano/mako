import { z } from 'zod'

export const createCheckoutSessionRequestSchema = z.object({
  lookup_key: z.string().min(1),
})
export type CreateCheckoutSessionRequest = z.infer<typeof createCheckoutSessionRequestSchema>

export const createCheckoutSessionResponseSchema = z.object({
  client_secret: z.string().min(1),
})
export type CreateCheckoutSessionResponse = z.infer<typeof createCheckoutSessionResponseSchema>

export const checkoutSessionStatusResponseSchema = z.object({
  status: z.enum(['open', 'complete', 'expired']),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  fulfilled: z.boolean(),
  mode: z.enum(['payment', 'subscription']),
})
export type CheckoutSessionStatusResponse = z.infer<typeof checkoutSessionStatusResponseSchema>
