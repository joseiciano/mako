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
