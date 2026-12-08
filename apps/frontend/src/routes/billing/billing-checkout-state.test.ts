import { describe, expect, it } from 'vitest'
import {
  checkoutReducer,
  initialCheckoutState,
  type CheckoutEvent,
  type CheckoutState,
} from './billing-checkout-state'

function run(events: CheckoutEvent[], from: CheckoutState = initialCheckoutState) {
  return events.reduce(checkoutReducer, from)
}

describe('checkout status machine', function checkoutStateSuite() {
  it('starts idle', function run_() {
    expect(initialCheckoutState).toEqual({ status: 'idle' })
  })

  it('walks the happy path idle -> loading-session -> ready -> confirming -> pending-fulfillment', function run_() {
    expect(run([{ type: 'session-requested' }]).status).toBe('loading-session')
    expect(
      run([{ type: 'session-requested' }, { type: 'form-ready' }]).status,
    ).toBe('ready')
    expect(
      run([
        { type: 'session-requested' },
        { type: 'form-ready' },
        { type: 'confirm-started' },
      ]).status,
    ).toBe('confirming')
    expect(
      run([
        { type: 'session-requested' },
        { type: 'form-ready' },
        { type: 'confirm-started' },
        { type: 'confirm-succeeded' },
      ]).status,
    ).toBe('pending-fulfillment')
  })

  it('fails from loading-session, ready and confirming with the message', function run_() {
    const failure: CheckoutEvent = { type: 'failed', message: 'Card declined' }
    expect(run([failure], { status: 'loading-session' })).toEqual({
      status: 'failed',
      message: 'Card declined',
      retry: 'in-place',
    })
    expect(run([failure], { status: 'ready' }).status).toBe('failed')
    expect(run([failure], { status: 'confirming' }).status).toBe('failed')
  })

  it('records that a failure needs a fresh session', function run_() {
    expect(
      run([{ type: 'failed', message: 'Session expired', retry: 'new-session' }], { status: 'confirming' }),
    ).toEqual({ status: 'failed', message: 'Session expired', retry: 'new-session' })
  })

  it('does not retry in place when a fresh session is needed', function run_() {
    const state: CheckoutState = { status: 'failed', message: 'x', retry: 'new-session' }
    expect(run([{ type: 'retry-in-place' }], state)).toEqual(state)
  })

  it('retries in place from failed back to ready, dropping the message', function run_() {
    const state = run([{ type: 'retry-in-place' }], {
      status: 'failed',
      message: 'Card declined',
      retry: 'in-place',
    })
    expect(state).toEqual({ status: 'ready' })
  })

  it('restarts a session from failed or expired', function run_() {
    expect(
      run([{ type: 'session-requested' }], { status: 'failed', message: 'x', retry: 'new-session' }),
    ).toEqual({ status: 'loading-session' })
    expect(run([{ type: 'session-requested' }], { status: 'expired' })).toEqual({
      status: 'loading-session',
    })
  })

  it('expires from loading-session, ready and failed', function run_() {
    expect(run([{ type: 'expired' }], { status: 'ready' }).status).toBe('expired')
    expect(run([{ type: 'expired' }], { status: 'loading-session' }).status).toBe(
      'expired',
    )
  })

  it('ignores events that are invalid for the current status', function run_() {
    expect(run([{ type: 'confirm-started' }])).toEqual(initialCheckoutState)
    expect(run([{ type: 'confirm-succeeded' }], { status: 'ready' }).status).toBe(
      'ready',
    )
    expect(run([{ type: 'form-ready' }], { status: 'confirming' }).status).toBe(
      'confirming',
    )
    expect(
      run([{ type: 'failed', message: 'late' }], { status: 'pending-fulfillment' })
        .status,
    ).toBe('pending-fulfillment')
    expect(run([{ type: 'session-requested' }], { status: 'confirming' }).status).toBe(
      'confirming',
    )
  })
})
