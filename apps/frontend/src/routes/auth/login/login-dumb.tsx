import type { FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { AuthSplitLayout } from '../shared/auth-split-layout'
import { LoginPracticePanel } from './login-practice-panel'

export type LoginFormValues = {
  email: string
  password: string
}

export type LoginFormErrors = {
  email?: string
  password?: string
}

export type LoginLinkError = 'TOKEN_EXPIRED' | 'INVALID_TOKEN'

const LOGIN_BANNER_COPY: Record<LoginLinkError, string> = {
  TOKEN_EXPIRED:
    'This verification link has expired. Sign in with the correct password to request a fresh link.',
  INVALID_TOKEN:
    'This verification link is invalid. Sign in with the correct password to request a fresh link.',
}

const VERIFIED_BANNER_COPY =
  'Your email has been verified. Sign in to continue.'

const UNVERIFIED_GUIDANCE_COPY =
  'We sent a fresh verification link. Check your email; delivery may take a few minutes.'

type LoginDumbProps = {
  values: LoginFormValues
  errors: LoginFormErrors
  formError: string | null
  search?: { verified?: boolean; error?: LoginLinkError }
  unverifiedGuidance?: boolean
  isSubmitting: boolean
  onValueChange: (field: keyof LoginFormValues, value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}
const INPUT_CLASS =
  'h-12 w-full rounded-control border border-line-strong bg-ground px-3.5 text-base text-ink'

export function LoginDumb(props: LoginDumbProps) {
  return (
    <AuthSplitLayout panel={<LoginPracticePanel />}>
      <h1 className="text-4xl font-extrabold tracking-[-0.045em] text-balance">
        Log in to Mako
      </h1>

      <form className="flex flex-col gap-5" onSubmit={props.onSubmit} noValidate>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Email</span>
          <input
            className={INPUT_CLASS}
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={props.values.email}
            onChange={function onEmailChange(event) {
              props.onValueChange('email', event.currentTarget.value)
            }}
          />
          {props.errors.email ? (
            <p className="text-sm text-rose-300">{props.errors.email}</p>
          ) : null}
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Password</span>
          <input
            className={INPUT_CLASS}
            type="password"
            name="password"
            autoComplete="current-password"
            value={props.values.password}
            onChange={function onPasswordChange(event) {
              props.onValueChange('password', event.currentTarget.value)
            }}
          />
          {props.errors.password ? (
            <p className="text-sm text-rose-300">{props.errors.password}</p>
          ) : null}
        </label>

        {props.search?.error ? (
          <p
            role="alert"
            className="rounded-control border border-amber-800 bg-amber-950/40 px-3 py-2 text-sm text-amber-200"
          >
            {LOGIN_BANNER_COPY[props.search.error]}
          </p>
        ) : null}

        {props.search?.error || props.unverifiedGuidance ? null : props.search?.verified ? (
          <p
            role="status"
            className="rounded-control border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200"
          >
            {VERIFIED_BANNER_COPY}
          </p>
        ) : null}

        {props.search?.error ? null : props.unverifiedGuidance ? (
          <p
            role="alert"
            className="rounded-control border border-sky-800 bg-sky-950/40 px-3 py-2 text-sm text-sky-200"
          >
            {UNVERIFIED_GUIDANCE_COPY}
          </p>
        ) : null}

        {props.formError ? (
          <p className="rounded-control border border-rose-900 bg-rose-950/40 px-3 py-2 text-sm text-rose-300">
            {props.formError}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={props.isSubmitting}
          className="h-[52px] w-full rounded-control bg-accent text-base font-bold text-on-accent transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {props.isSubmitting ? 'Logging in...' : 'Log in'}
        </button>
      </form>

      <p className="text-[15px] text-muted">
        New to Mako?{' '}
        <Link to="/register" className="font-bold text-ink">
          Create a free account
        </Link>
      </p>
    </AuthSplitLayout>
  )
}
