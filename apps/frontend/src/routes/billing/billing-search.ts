export type BillingSearch = {
  session_id?: string
}

// Stripe puts the session id here when it sends the buyer back after a 3DS or
// bank redirect. The value reaches a request path, so anything that is not a
// plausible Checkout Session id is dropped.
const SESSION_ID_PATTERN = /^cs_[A-Za-z0-9_]{1,250}$/

export function validateBillingSearch(search: Record<string, unknown>): BillingSearch {
  const sessionId = search.session_id
  return typeof sessionId === 'string' && SESSION_ID_PATTERN.test(sessionId)
    ? { session_id: sessionId }
    : {}
}
