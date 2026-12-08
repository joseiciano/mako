// Stripe and validation steps for setup-stripe-env.mjs. Nothing here prints a full secret.

import { randomUUID } from 'node:crypto'
import { assertFrontendOrigin } from './sync-portal-configuration.mjs'

const WEBHOOK_PATH = '/api/payments/webhook'
const SECRET_TOKEN = /\b(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]+|\bwhsec_[A-Za-z0-9]+/g

export function maskSecret(value) {
  const prefix = /^(?:(?:sk|rk|pk)_(?:test|live)_|whsec_)/.exec(value ?? '')?.[0]
  if (!prefix || value.length < prefix.length + 8) {
    return '****'
  }
  return `${prefix}...${value.slice(-4)}`
}

export function redactSecrets(text) {
  return String(text).replace(SECRET_TOKEN, maskSecret)
}

export function assertKeyModes({ environment, live, secretKey, publishableKey }) {
  const mode = environment === 'production' ? 'live' : 'test'
  const secretOk = secretKey.startsWith(`sk_${mode}_`) || secretKey.startsWith(`rk_${mode}_`)
  if (!secretOk) {
    throw new Error(`${environment} needs a ${mode} secret key (sk_${mode}_ or rk_${mode}_).`)
  }
  if (!publishableKey.startsWith(`pk_${mode}_`)) {
    throw new Error(`${environment} needs a ${mode} publishable key (pk_${mode}_).`)
  }
  if (mode === 'live' && !live) {
    throw new Error('Refusing to use live Stripe keys. Pass --live to run against live mode.')
  }
}

function isLoopbackHost(hostname) {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(hostname) || hostname === '[::1]' || hostname === '0.0.0.0'
}

export function resolveOrigins({ environment, backendUrl, frontendOrigin }) {
  if (!backendUrl?.trim()) {
    throw new Error('BETTER_AUTH_URL is not set in the env file. Set it to the backend origin, e.g. https://api.example.com.')
  }
  let backend
  try {
    backend = new URL(backendUrl.trim())
  } catch {
    throw new Error('BETTER_AUTH_URL must be an http(s) URL.')
  }
  if (backend.protocol !== 'http:' && backend.protocol !== 'https:') {
    throw new Error('BETTER_AUTH_URL must be an http(s) URL.')
  }
  if (environment !== 'local' && isLoopbackHost(backend.hostname)) {
    throw new Error(`BETTER_AUTH_URL points at ${backend.hostname}, which Stripe cannot reach. Use the public backend origin for ${environment}.`)
  }
  const frontend = assertFrontendOrigin(frontendOrigin)
  if (environment === 'production' && (!backend.origin.startsWith('https://') || !frontend.startsWith('https://'))) {
    throw new Error('Production needs https for both BETTER_AUTH_URL and FRONTEND_ORIGIN.')
  }
  return { backendOrigin: backend.origin, frontendOrigin: frontend }
}

export function webhookUrl(backendOrigin) {
  return `${backendOrigin}${WEBHOOK_PATH}`
}

export async function verifyAccount(stripe) {
  let account
  try {
    account = await stripe.accounts.retrieveCurrent()
  } catch (error) {
    throw new Error(`Stripe rejected the secret key: ${redactSecrets(error instanceof Error ? error.message : error)}`)
  }
  const name = account.settings?.dashboard?.display_name ?? account.business_profile?.name ?? '(no display name)'
  return { id: account.id, name }
}

async function listAllEndpoints(stripe) {
  const endpoints = []
  let startingAfter
  for (;;) {
    const page = await stripe.webhookEndpoints.list({ limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) })
    endpoints.push(...page.data)
    if (!page.has_more || page.data.length === 0) {
      return endpoints
    }
    startingAfter = page.data[page.data.length - 1].id
  }
}

function sameEvents(left, right) {
  return JSON.stringify([...left].sort()) === JSON.stringify([...right].sort())
}

async function createEndpoint({ stripe, url, environment, events }) {
  return stripe.webhookEndpoints.create(
    {
      url,
      enabled_events: [...events],
      description: `Mako ${environment} payments webhook`,
      metadata: { managed_by: 'mako', environment },
    },
    { idempotencyKey: `setup-webhook-${environment}-${randomUUID()}` },
  )
}

export async function ensureWebhookEndpoint({ stripe, url, environment, events, storedSecret, confirm, skipConfirm = false, log }) {
  const matches = (await listAllEndpoints(stripe)).filter(function sameUrl(endpoint) { return endpoint.url === url })
  if (matches.length > 1) {
    throw new Error(`Found ${matches.length} webhook endpoints for ${url} (${matches.map(function id(endpoint) { return endpoint.id }).join(', ')}). Delete the extras in the Stripe Dashboard, then run again.`)
  }
  const existing = matches[0]

  if (!existing) {
    const created = await createEndpoint({ stripe, url, environment, events })
    return { endpoint: created, secret: created.secret, action: 'created' }
  }

  const hasSecret = storedSecret?.startsWith('whsec_') && storedSecret.length > 'whsec_'.length
  const keepStored = hasSecret && (skipConfirm || await confirm(`Keep STRIPE_WEBHOOK_SECRET (${maskSecret(storedSecret)}) for ${existing.id}? Stripe cannot check it.`))
  if (keepStored) {
    if (existing.status !== 'disabled' && sameEvents(existing.enabled_events, events)) {
      return { endpoint: existing, secret: storedSecret, action: 'unchanged' }
    }
    await stripe.webhookEndpoints.update(existing.id, { enabled_events: [...events], disabled: false })
    return { endpoint: { ...existing, enabled_events: [...events], status: 'enabled' }, secret: storedSecret, action: 'updated' }
  }

  log(`Endpoint ${existing.id} already exists for ${url}, but ${hasSecret ? 'you chose not to keep the STRIPE_WEBHOOK_SECRET in the env file' : 'the env file has no STRIPE_WEBHOOK_SECRET'}.`)
  log('Stripe shows a signing secret only when it creates the endpoint, so it cannot be read back.')
  const approved = await confirm(`Delete endpoint ${existing.id} and create it again to get a new secret?`)
  if (!approved) {
    if (existing.status === 'disabled' || !sameEvents(existing.enabled_events, events)) {
      log(`Warning: ${existing.id} is ${existing.status === 'disabled' ? 'disabled' : 'subscribed to different events'} and was left as it is, so webhooks may not arrive.`)
    }
    return { endpoint: existing, secret: null, action: 'kept-without-secret' }
  }
  const created = await createEndpoint({ stripe, url, environment, events })
  try {
    await stripe.webhookEndpoints.del(existing.id)
  } catch (error) {
    log(`The new endpoint ${created.id} was created, but deleting ${existing.id} failed: ${redactSecrets(error instanceof Error ? error.message : error)}`)
    log(`Delete ${existing.id} in the Stripe Dashboard by hand. Two endpoints now receive events for ${url}.`)
  }
  return { endpoint: created, secret: created.secret, action: 'recreated' }
}
