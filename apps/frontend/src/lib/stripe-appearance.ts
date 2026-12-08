import type { StripeCheckoutFormSdkOptions } from '@stripe/stripe-js'

// Theme tokens for Stripe's embedded checkout, matching the rest of the
// billing page.
export const stripeAppearance: NonNullable<StripeCheckoutFormSdkOptions['appearance']> = {
  theme: 'night',
  variables: {
    colorPrimary: '#10b981',
    colorBackground: '#1e293b',
    colorText: '#f1f5f9',
    colorDanger: '#f87171',
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
  },
}
