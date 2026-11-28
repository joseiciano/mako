import {
  CheckoutForm,
  CheckoutFormProvider,
  useCheckoutForm,
} from '@stripe/react-stripe-js/checkout'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useFulfillmentPolling } from '#/hooks/use-fulfillment-polling'
import { isSubscriptionExistsError, useCreateCheckoutSession } from '#/hooks/use-payments'
import { refreshBillingQueries } from '#/lib/refresh-billing-queries'
import { getStripeLoader } from '#/lib/stripe'
import { stripeAppearance } from '#/lib/stripe-appearance'
import { BillingCheckoutDumb } from './billing-checkout-dumb'
import { rememberCheckoutKind } from './billing-checkout-kind'
import {
  checkoutReducer,
  initialCheckoutState,
  type CheckoutEvent,
} from './billing-checkout-state'

export type BillingCheckoutProps = {
  /** A one-time pack or a monthly plan. */
  kind: 'pack' | 'plan'
  /** Catalog lookup key of the selected pack or plan. */
  lookupKey: string
  packageName: string
  packageAmountLabel: string
  onCancel: () => void
  /** A plan checkout was refused because the learner already has a plan. */
  onSubscriptionExists?: () => void
}

const CONFIRM_FAILURE_MESSAGE =
  "We couldn't process your payment. Please review your details and try again, or cancel to choose a different package."

/**
 * Owns the purchase status machine: creates the Checkout Session, mounts
 * Stripe's embedded form, confirms in place and then watches the balance. It
 * never grants credits; the webhook does, and this only displays server state.
 */
export function BillingCheckout(props: BillingCheckoutProps) {
  const stripePromise = getStripeLoader()
  const queryClient = useQueryClient()
  const createSession = useCreateCheckoutSession()
  const [state, dispatch] = useReducer(checkoutReducer, initialCheckoutState)
  const [clientSecret, setClientSecret] = useState<string>()
  const startedRef = useRef(false)

  function startSession() {
    // Drop any previous secret so the old form unmounts before the new one.
    setClientSecret(undefined)
    dispatch({ type: 'session-requested' })
    createSession.mutate(
      { lookup_key: props.lookupKey },
      {
        onSuccess: function handleSession(result) {
          setClientSecret(result.client_secret)
        },
        onError: function handleSessionError(error) {
          if (isSubscriptionExistsError(error)) {
            props.onSubscriptionExists?.()
            return
          }
          dispatch({ type: 'failed', message: error.message, retry: 'new-session' })
        },
      },
    )
  }

  useEffect(function startSessionOnMount() {
    if (!stripePromise || startedRef.current) {
      return
    }
    startedRef.current = true
    rememberCheckoutKind(props.kind)
    startSession()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const polling = useFulfillmentPolling({
    enabled: state.status === 'pending-fulfillment',
    watchSubscription: props.kind === 'plan',
  })
  const includeSubscription = props.kind === 'plan'

  const providerOptions = useMemo(
    function buildProviderOptions() {
      return clientSecret ? { clientSecret, appearance: stripeAppearance } : undefined
    },
    [clientSecret],
  )

  if (!stripePromise) {
    return (
      <BillingCheckoutDumb
        status="setup-error"
        message="Payment checkout is temporarily unavailable. Please try again later."
        onCancel={props.onCancel}
      />
    )
  }

  function handleRetry() {
    if (clientSecret && state.retry !== 'new-session') {
      dispatch({ type: 'retry-in-place' })
      return
    }
    startSession()
  }

  function handleCancelOrDone() {
    if (state.status === 'pending-fulfillment') {
      void refreshBillingQueries(queryClient, { includeSubscription })
    }
    props.onCancel()
  }

  return (
    <BillingCheckoutDumb
      status={state.status}
      message={state.message}
      packageName={props.packageName}
      packageAmountLabel={props.packageAmountLabel}
      onCancel={handleCancelOrDone}
      onRetry={handleRetry}
      onRefreshBalance={function handleRefresh() {
        void refreshBillingQueries(queryClient, { includeSubscription })
      }}
      fulfillment={polling.phase}
      credits={polling.credits}
      kind={props.kind}
      subscribedCredits={polling.subscription?.credits_per_period}
      renderForm={
        providerOptions
          ? function renderForm() {
              return (
                <CheckoutFormProvider stripe={stripePromise} options={providerOptions}>
                  <EmbeddedForm dispatch={dispatch} />
                </CheckoutFormProvider>
              )
            }
          : undefined
      }
    />
  )
}

const EXPIRED_MESSAGE = 'This checkout session expired. Try again to start a new one.'

// Stripe has no dedicated confirm error code for an expired session, so read
// the session status it reports, with the error text as a fallback.
function isSessionExpired(checkout: { status: { type: string } }, errorMessage: string): boolean {
  return checkout.status.type === 'expired' || /expired/i.test(errorMessage)
}

function EmbeddedForm(props: { dispatch: (event: CheckoutEvent) => void }) {
  const checkoutState = useCheckoutForm()
  const { dispatch } = props

  return (
    <CheckoutForm
      onReady={function handleReady() {
        dispatch({ type: 'form-ready' })
      }}
      onLoadError={function handleLoadError(event) {
        dispatch({
          type: 'failed',
          message: event.error.message ?? 'The payment form could not load. Please try again.',
          retry: 'new-session',
        })
      }}
      onConfirm={async function handleConfirm(event) {
        if (checkoutState.type !== 'success') {
          return
        }
        dispatch({ type: 'confirm-started' })
        try {
          const result = await checkoutState.checkout.confirm({
            formConfirmEvent: event,
            redirect: 'if_required',
          })
          if (result.type === 'success') {
            dispatch({ type: 'confirm-succeeded' })
          } else if (isSessionExpired(checkoutState.checkout, result.error.message)) {
            dispatch({ type: 'failed', message: EXPIRED_MESSAGE, retry: 'new-session' })
          } else {
            dispatch({ type: 'failed', message: result.error.message })
          }
        } catch {
          dispatch({ type: 'failed', message: CONFIRM_FAILURE_MESSAGE })
        }
      }}
    />
  )
}
