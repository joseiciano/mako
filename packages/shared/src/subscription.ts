import { z } from 'zod'

export const subscriptionPlanSchema = z.object({
  lookup_key: z.string().min(1),
  display_name: z.string().min(1),
  amount_cents: z.number().int().positive(),
  credits_per_period: z.number().int().positive(),
  interval: z.literal('month'),
})
export type SubscriptionPlan = z.infer<typeof subscriptionPlanSchema>

export const subscriptionPlanListResponseSchema = z.object({
  plans: z.array(subscriptionPlanSchema),
})
export type SubscriptionPlanListResponse = z.infer<typeof subscriptionPlanListResponseSchema>

export const subscriptionStatusSchema = z.enum([
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
])
export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>

export const subscriptionStateSchema = z.object({
  lookup_key: z.string().min(1),
  display_name: z.string().min(1),
  status: subscriptionStatusSchema,
  current_period_end: z.string().datetime(),
  cancel_at_period_end: z.boolean(),
  scheduled_lookup_key: z.string().min(1).nullable(),
  credits_per_period: z.number().int().positive(),
})
export type SubscriptionState = z.infer<typeof subscriptionStateSchema>

export const subscriptionStateResponseSchema = z.object({
  subscription: subscriptionStateSchema.nullable(),
})
export type SubscriptionStateResponse = z.infer<typeof subscriptionStateResponseSchema>

export const createPortalSessionResponseSchema = z.object({
  url: z
    .string()
    .url()
    .refine(function isHttps(value) {
      return URL.canParse(value) && new URL(value).protocol === 'https:'
    }, 'The portal URL must use https'),
})
export type CreatePortalSessionResponse = z.infer<typeof createPortalSessionResponseSchema>
