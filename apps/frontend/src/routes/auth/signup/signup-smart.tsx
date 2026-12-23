import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import {
  getAuthErrorMessage,
  throwIfAuthResultHasError,
} from '#/routes/auth/shared/auth-flow'
import { authClient } from '#/lib/auth-client'
import {
  SignupDumb,
  type SignupFormErrors,
  type SignupFormValues,
} from './signup-dumb'

const TERMS_ERROR = 'Accept the Terms and conditions to create an account.'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateSignupForm(values: SignupFormValues): SignupFormErrors {
  const errors: SignupFormErrors = {}

  if (values.name.trim().length < 2) {
    errors.name = 'Name must be at least 2 characters.'
  }

  if (values.email.trim().length === 0) {
    errors.email = 'Email is required.'
  } else if (!EMAIL_REGEX.test(values.email)) {
    errors.email = 'Enter a valid email address.'
  }

  if (values.password.trim().length < 8) {
    errors.password = 'Password must be at least 8 characters.'
  }

  if (!values.acceptedTerms) {
    errors.terms = TERMS_ERROR
  }

  return errors
}

export function hasSignupErrors(errors: SignupFormErrors): boolean {
  return (
    typeof errors.name === 'string' ||
    typeof errors.email === 'string' ||
    typeof errors.password === 'string' ||
    typeof errors.terms === 'string'
  )
}

export function SignupSmart() {
  const navigate = useNavigate()

  const [values, setValues] = useState<SignupFormValues>({
    name: '',
    email: '',
    password: '',
    acceptedTerms: false,
  })
  const [errors, setErrors] = useState<SignupFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const signupMutation = useMutation({
    mutationFn: async function signUpWithEmail(input: SignupFormValues) {
      const { name, email, password } = input
      const result = await authClient.signUp.email({
        name,
        email,
        password,
        callbackURL: new URL('/login?verified=true', window.location.origin)
          .toString(),
      })
      throwIfAuthResultHasError(result)

      return result
    },
    onSuccess: async function onSignupSuccess() {
      await navigate({ to: '/verify-email' })
    },
    onError: function onSignupError(error: unknown) {
      setFormError(getAuthErrorMessage(error))
    },
  })

  function handleValueChange(
    field: keyof SignupFormValues,
    value: string | boolean,
  ) {
    setValues(function updateValues(previousValues) {
      return {
        ...previousValues,
        [field]: value,
      }
    })

    setErrors(function clearFieldError(previousErrors) {
      const errorKey = field === 'acceptedTerms' ? 'terms' : field
      return {
        ...previousErrors,
        [errorKey]: undefined,
      }
    })
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)

    const validationErrors = validateSignupForm(values)
    if (hasSignupErrors(validationErrors)) {
      setErrors(validationErrors)
      return
    }

    setErrors({})
    signupMutation.mutate(values)
  }

  return (
    <SignupDumb
      values={values}
      errors={errors}
      formError={formError}
      isSubmitting={signupMutation.isPending}
      onValueChange={handleValueChange}
      onSubmit={handleSubmit}
    />
  )
}
