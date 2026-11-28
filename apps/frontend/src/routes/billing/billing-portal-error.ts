import { ApiError } from '#/lib/http-transport'

export const PORTAL_GENERIC_ERROR =
  'We could not open subscription management. Try again in a moment.'

/** Maps a failed portal-session request to a message safe to show the user. */
export function describePortalError(error: Error | null): string | undefined {
  if (!error) {
    return undefined
  }

  if (error instanceof ApiError && error.status === 409) {
    return 'We could not find a billing account for you yet. Contact support if this keeps happening.'
  }

  return PORTAL_GENERIC_ERROR
}
