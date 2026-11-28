export type CheckoutStatus =
  | 'idle'
  | 'loading-session'
  | 'ready'
  | 'confirming'
  | 'pending-fulfillment'
  | 'failed'
  | 'expired'

export type CheckoutState = {
  status: CheckoutStatus
  message?: string
}

export type CheckoutEvent =
  | { type: 'session-requested' }
  | { type: 'form-ready' }
  | { type: 'confirm-started' }
  | { type: 'confirm-succeeded' }
  | { type: 'failed'; message: string }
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
        ? { status: 'failed', message: event.message }
        : state
    case 'retry-in-place':
      return state.status === 'failed' ? { status: 'ready' } : state
    case 'expired':
      return ['loading-session', 'ready', 'failed'].includes(state.status)
        ? { status: 'expired' }
        : state
  }
}
