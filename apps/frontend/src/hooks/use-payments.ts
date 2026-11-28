import type {
  CheckoutSessionStatusResponse,
  CreateCheckoutSessionRequest,
  CreateCheckoutSessionResponse,
  CreatePortalSessionResponse,
  CreditPackageListResponse,
  SubscriptionPlanListResponse,
  SubscriptionStateResponse,
} from '@mako/shared'
import {
  checkoutSessionStatusResponseSchema,
  createCheckoutSessionRequestSchema,
  createCheckoutSessionResponseSchema,
  createPortalSessionResponseSchema,
  creditPackageListResponseSchema,
  subscriptionPlanListResponseSchema,
  subscriptionStateResponseSchema,
} from '@mako/shared'
import {
  useMutation,
  useQuery,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query'
import {
  ApiError,
  createApiRequestInit,
  createApiUrl,
  demoSessionHeaders,
  parseResponse,
  readErrorMessage,
} from '../lib/http-transport'

export const creditPackagesQueryKey = ['payments', 'packages'] as const

export function useCreditPackages(): UseQueryResult<
  CreditPackageListResponse,
  Error
> {
  return useQuery({
    queryKey: creditPackagesQueryKey,
    queryFn: function getCreditPackagesQuery({ signal }) {
      return fetchCreditPackages(fetch, signal)
    },
  })
}

export const plansQueryKey = ['payments', 'plans'] as const

export function usePlans(): UseQueryResult<SubscriptionPlanListResponse, Error> {
  return useQuery({
    queryKey: plansQueryKey,
    queryFn: function getPlansQuery({ signal }) {
      return fetchPlans(fetch, signal)
    },
  })
}

export const subscriptionQueryKey = ['payments', 'subscription'] as const

export function useSubscription(): UseQueryResult<
  SubscriptionStateResponse,
  Error
> {
  return useQuery({
    queryKey: subscriptionQueryKey,
    queryFn: function getSubscriptionQuery({ signal }) {
      return fetchSubscription(fetch, signal)
    },
    // The webhook may update the row right after a portal action, so a
    // returning visit must not serve a cached copy.
    staleTime: 0,
  })
}

export function useCreatePortalSession(): UseMutationResult<
  CreatePortalSessionResponse,
  Error,
  void
> {
  return useMutation({
    mutationFn: function createPortalSessionMutation() {
      return createPortalSession()
    },
  })
}

export function checkoutSessionStatusQueryKey(sessionId: string) {
  return ['payments', 'checkout-session', sessionId] as const
}

export function useCreateCheckoutSession(): UseMutationResult<
  CreateCheckoutSessionResponse,
  Error,
  CreateCheckoutSessionRequest
> {
  return useMutation({
    mutationFn: function createCheckoutSessionMutation(payload) {
      return createCheckoutSession(payload)
    },
  })
}

// The status is read once per return, so a failed read (for example a 404 for
// another user's session) is surfaced right away instead of retried.
export function useCheckoutSessionStatus(
  sessionId: string | undefined,
): UseQueryResult<CheckoutSessionStatusResponse, Error> {
  return useQuery({
    queryKey: checkoutSessionStatusQueryKey(sessionId ?? ''),
    queryFn: function getCheckoutSessionStatusQuery() {
      return fetchCheckoutSessionStatus(sessionId ?? '')
    },
    enabled: Boolean(sessionId),
    retry: false,
    staleTime: 0,
  })
}

export async function fetchCreditPackages(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<CreditPackageListResponse> {
  const response = await fetchImpl(
    createApiUrl('/api/payments/packages'),
    createApiRequestInit({
      headers: demoSessionHeaders,
      signal,
    }),
  )

  const payload = await parseResponse(response)

  if (!response.ok) {
    throw new Error(
      readErrorMessage(payload, 'Unable to load credit packages.'),
    )
  }

  return creditPackageListResponseSchema.parse(payload)
}

export async function fetchPlans(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SubscriptionPlanListResponse> {
  const response = await fetchImpl(
    createApiUrl('/api/payments/plans'),
    createApiRequestInit({ headers: demoSessionHeaders, signal }),
  )

  const payload = await parseResponse(response)

  if (!response.ok) {
    throw new Error(readErrorMessage(payload, 'Unable to load plans.'))
  }

  return subscriptionPlanListResponseSchema.parse(payload)
}

/** The checkout call answers 409 `{ error: 'subscription_exists' }` for a user with a live plan. */
export function isSubscriptionExistsError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.message === 'subscription_exists'
  )
}

export async function createCheckoutSession(
  payload: CreateCheckoutSessionRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<CreateCheckoutSessionResponse> {
  const parsedPayload = createCheckoutSessionRequestSchema.parse(payload)

  const response = await fetchImpl(
    createApiUrl('/api/payments/checkout-session'),
    createApiRequestInit({
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...demoSessionHeaders,
      },
      body: JSON.stringify(parsedPayload),
    }),
  )

  const responsePayload = await parseResponse(response)

  if (!response.ok) {
    throw new ApiError(
      readErrorMessage(responsePayload, 'Unable to start your purchase.'),
      response.status,
    )
  }

  return createCheckoutSessionResponseSchema.parse(responsePayload)
}

export async function fetchCheckoutSessionStatus(
  sessionId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CheckoutSessionStatusResponse> {
  const response = await fetchImpl(
    createApiUrl(`/api/payments/checkout-session/${encodeURIComponent(sessionId)}`),
    createApiRequestInit({ headers: demoSessionHeaders }),
  )

  const payload = await parseResponse(response)

  if (!response.ok) {
    throw new Error(
      readErrorMessage(payload, 'Unable to check your purchase status.'),
    )
  }

  return checkoutSessionStatusResponseSchema.parse(payload)
}

export async function fetchSubscription(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SubscriptionStateResponse> {
  const response = await fetchImpl(
    createApiUrl('/api/payments/subscription'),
    createApiRequestInit({ headers: demoSessionHeaders, signal }),
  )

  const payload = await parseResponse(response)

  if (!response.ok) {
    throw new Error(readErrorMessage(payload, 'Unable to load your subscription.'))
  }

  return subscriptionStateResponseSchema.parse(payload)
}

// The status rides on the error so the caller can tell a missing billing
// account (409) from a server failure.
export async function createPortalSession(
  fetchImpl: typeof fetch = fetch,
): Promise<CreatePortalSessionResponse> {
  const response = await fetchImpl(
    createApiUrl('/api/payments/portal-session'),
    createApiRequestInit({
      method: 'POST',
      headers: demoSessionHeaders,
    }),
  )

  const payload = await parseResponse(response)

  if (!response.ok) {
    throw new ApiError(
      readErrorMessage(payload, 'Unable to open subscription management.'),
      response.status,
    )
  }

  return createPortalSessionResponseSchema.parse(payload)
}
