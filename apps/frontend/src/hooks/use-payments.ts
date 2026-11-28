import type {
  CheckoutSessionStatusResponse,
  CreateCheckoutSessionRequest,
  CreateCheckoutSessionResponse,
  CreatePaymentIntentRequest,
  CreatePaymentIntentResponse,
  CreditPackageListResponse,
} from '@mako/shared'
import {
  checkoutSessionStatusResponseSchema,
  createCheckoutSessionRequestSchema,
  createCheckoutSessionResponseSchema,
  createPaymentIntentRequestSchema,
  createPaymentIntentResponseSchema,
  creditPackageListResponseSchema,
} from '@mako/shared'
import {
  useMutation,
  useQuery,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query'
import {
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

export function useCreatePaymentIntent(): UseMutationResult<
  CreatePaymentIntentResponse,
  Error,
  CreatePaymentIntentRequest
> {
  return useMutation({
    mutationFn: function createPaymentIntentMutation(payload) {
      return createPaymentIntent(payload)
    },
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

export async function createPaymentIntent(
  payload: CreatePaymentIntentRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<CreatePaymentIntentResponse> {
  const parsedPayload = createPaymentIntentRequestSchema.parse(payload)

  const response = await fetchImpl(
    createApiUrl('/api/payments/create-intent'),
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
    throw new Error(
      readErrorMessage(responsePayload, 'Unable to start your purchase.'),
    )
  }

  return createPaymentIntentResponseSchema.parse(responsePayload)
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
    throw new Error(
      readErrorMessage(responsePayload, 'Unable to start your purchase.'),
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
