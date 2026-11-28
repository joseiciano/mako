export type CheckoutKind = 'pack' | 'plan'

const STORAGE_KEY = 'mako.billing.checkout-kind'

/**
 * The status endpoint cannot tell a plan session from a pack session, so the
 * page remembers what it opened. After a redirect back from Stripe the return
 * view reads it. Storage can be unavailable; the fallback is the pack flow.
 */
export function rememberCheckoutKind(kind: CheckoutKind): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, kind)
  } catch {
    // Private mode or blocked storage: the return view falls back to a pack.
  }
}

export function readCheckoutKind(): CheckoutKind {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === 'plan' ? 'plan' : 'pack'
  } catch {
    return 'pack'
  }
}
