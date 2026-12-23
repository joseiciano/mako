import type { FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { AuthSplitLayout } from '../shared/auth-split-layout'
import { SignupPerksPanel } from './signup-perks-panel'

export type SignupFormValues = {
  name: string
  email: string
  password: string
  acceptedTerms: boolean
}

export type SignupFormErrors = {
  name?: string
  email?: string
  password?: string
  terms?: string
}

type SignupDumbProps = {
  values: SignupFormValues
  errors: SignupFormErrors
  formError: string | null
  isSubmitting: boolean
  onValueChange: (field: keyof SignupFormValues, value: string | boolean) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

const INPUT_CLASS =
  'h-12 w-full rounded-control border border-line-strong bg-ground px-3.5 text-base text-ink'

const TERMS_LINK_CLASS = 'text-ink underline underline-offset-[3px] hover:text-accent'

export function SignupDumb(props: SignupDumbProps) {
  return (
    <AuthSplitLayout panel={<SignupPerksPanel />}>
      <h1 className="text-4xl font-extrabold tracking-[-0.045em] text-balance">
        Create your free account
      </h1>
      <p className="text-base leading-normal text-muted">
        Includes one free peer mock and one free AI mock. No card needed.
      </p>

      <form className="flex flex-col gap-5" onSubmit={props.onSubmit} noValidate>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Name</span>
          <input
            className={INPUT_CLASS}
            type="text"
            name="name"
            autoComplete="name"
            placeholder="Ada Lovelace"
            value={props.values.name}
            onChange={function onNameChange(event) {
              props.onValueChange('name', event.currentTarget.value)
            }}
          />
          {props.errors.name ? (
            <p className="text-sm text-rose-300">{props.errors.name}</p>
          ) : null}
        </label>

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

        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Password</span>
            <input
              className={INPUT_CLASS}
              type="password"
              name="password"
              autoComplete="new-password"
              aria-describedby="password-hint"
              value={props.values.password}
              onChange={function onPasswordChange(event) {
                props.onValueChange('password', event.currentTarget.value)
              }}
            />
          </label>
          <span id="password-hint" className="text-[13px] text-muted">
            At least 8 characters.
          </span>
          {props.errors.password ? (
            <p className="text-sm text-rose-300">{props.errors.password}</p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-3">
            <input
              id="accepted-terms"
              className="size-[22px] flex-none accent-accent"
              type="checkbox"
              name="acceptedTerms"
              checked={props.values.acceptedTerms}
              aria-invalid={props.errors.terms ? true : undefined}
              aria-describedby={props.errors.terms ? 'accepted-terms-error' : undefined}
              onChange={function onTermsChange(event) {
                props.onValueChange('acceptedTerms', event.currentTarget.checked)
              }}
            />
            <label
              htmlFor="accepted-terms"
              className="text-sm leading-normal text-muted"
            >
              I agree to the{' '}
              <Link to="/terms" className={TERMS_LINK_CLASS}>
                Terms and conditions
              </Link>{' '}
              and have read the{' '}
              <Link to="/privacy" className={TERMS_LINK_CLASS}>
                Privacy policy
              </Link>
            </label>
          </div>
          {props.errors.terms ? (
            <p id="accepted-terms-error" className="text-sm text-rose-300">
              {props.errors.terms}
            </p>
          ) : null}
        </div>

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
          {props.isSubmitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <p className="text-[15px] text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-ink">
          Log in
        </Link>
      </p>
    </AuthSplitLayout>
  )
}
