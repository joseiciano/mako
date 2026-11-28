export type CheckoutStatus =
  | 'idle'
  | 'loading-session'
  | 'ready'
  | 'confirming'
  | 'pending-fulfillment'
  | 'failed'
  | 'expired'

/** How "Try again" recovers: reuse the mounted form, or start a new session. */
export type CheckoutRetry = 'in-place' | 'new-session'

export type CheckoutState = {
  status: CheckoutStatus
  message?: string
  retry?: CheckoutRetry
}

export type CheckoutEvent =
  | { type: 'session-requested' }
  | { type: 'form-ready' }
  | { type: 'confirm-started' }
  | { type: 'confirm-succeeded' }
  | { type: 'failed'; message: string; retry?: CheckoutRetry }
  | { type: 'retry-in-place' }
  | { type: 'expired' }

export const initialCheckoutState: CheckoutState = { status: 'idle' }

// Events that are invalid for the current status leave the state unchanged, so
// a late callback (for example a form-ready after a confirm started) cannot
// move the checkout backwards.
export function checkoutReducer(
  state: CheckoutState,
  event: CheckoutEvent,
): CheckoutState {
  switch (event.type) {
    case 'session-requested':
      return ['idle', 'failed', 'expired'].includes(state.status)
        ? { status: 'loading-session' }
        : state
    case 'form-ready':
      return state.status === 'loading-session' ? { status: 'ready' } : state
    case 'confirm-started':
      return state.status === 'ready' ? { status: 'confirming' } : state
    case 'confirm-succeeded':
      return state.status === 'confirming' ? { status: 'pending-fulfillment' } : state
    case 'failed':
      return ['loading-session', 'ready', 'confirming'].includes(state.status)
        ? { status: 'failed', message: event.message, retry: event.retry ?? 'in-place' }
        : state
    case 'retry-in-place':
      return state.status === 'failed' && state.retry !== 'new-session' ? { status: 'ready' } : state
    case 'expired':
      return ['loading-session', 'ready', 'failed'].includes(state.status)
        ? { status: 'expired' }
        : state
  }
}
