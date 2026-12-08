// Sets up Stripe for one deployment environment and writes the values into its gitignored env file:
//   1. validates the keys and origins, and confirms the Stripe account;
//   2. creates or updates the webhook endpoint at <BETTER_AUTH_URL>/api/payments/webhook;
//   3. writes STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and VITE_STRIPE_PUBLISHABLE_KEY;
//   4. syncs the catalog and portal configuration.
// It does not upload anything: load the values into the environment's Doppler config afterwards
// (`doppler secrets upload --config <stg|prd> <envfile>`). Doppler syncs them to GitHub.
//
// Usage: node packages/shared-backend/scripts/setup-stripe-env.mjs <staging|production> <path/to/.env file> [--live] [--yes]
// Needs Node >= 22.18 (imports TypeScript sources by type stripping).

import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { assertGitignored, assertWritable, isPlaceholder, parseEnv, readEnvFile, upsertEnv, writeEnvFileAtomic } from './stripe-env-file.mjs'
import { createPrompts } from './stripe-env-prompts.mjs'
import { assertKeyModes, ensureWebhookEndpoint, maskSecret, redactSecrets, resolveOrigins, verifyAccount, webhookUrl } from './stripe-env-steps.mjs'
import { assertSafeKey, syncCatalog } from './sync-stripe-catalog.mjs'

const USAGE = 'Usage: setup-stripe-env.mjs <staging|production> <path/to/.env file> [--live] [--yes]'

export function parseArgs(argv) {
  const flags = argv.filter(function isFlag(arg) { return arg.startsWith('--') })
  const positional = argv.filter(function isPositional(arg) { return !arg.startsWith('--') })
  const [environment, envFile] = positional
  const unknown = flags.some(function isUnknown(flag) { return flag !== '--live' && flag !== '--yes' })
  if ((environment !== 'staging' && environment !== 'production') || !envFile || positional.length > 2 || unknown) {
    throw new Error(USAGE)
  }
  return { environment, envFile, live: flags.includes('--live'), yes: flags.includes('--yes') }
}

async function resolveKey({ label, stored, prompts, yes }) {
  if (!isPlaceholder(stored)) {
    const keep = yes || await prompts.confirm(`Keep the ${label} already in the env file (${maskSecret(stored)})?`)
    if (keep) {
      return stored
    }
  }
  const entered = await prompts.secret(`Stripe ${label}`)
  if (!entered) {
    throw new Error(`No ${label} entered.`)
  }
  return entered
}

export async function runSetup({ environment, envFile, live, yes }, deps) {
  const { createStripe, prompts, webhookEvents, syncCatalog: sync, log } = deps
  // --yes only skips confirmations in staging. Production always asks.
  const skipConfirm = yes && environment !== 'production'
  const env = parseEnv(readEnvFile(envFile))
  const { backendOrigin, frontendOrigin } = resolveOrigins({
    environment,
    backendUrl: env.get('BETTER_AUTH_URL'),
    frontendOrigin: env.get('FRONTEND_ORIGIN'),
  })
  assertGitignored(envFile)
  assertWritable(envFile)

  const secretKey = await resolveKey({ label: 'secret key', stored: env.get('STRIPE_SECRET_KEY'), prompts, yes: skipConfirm })
  const publishableKey = await resolveKey({ label: 'publishable key', stored: env.get('VITE_STRIPE_PUBLISHABLE_KEY'), prompts, yes: skipConfirm })
  assertKeyModes({ environment, live, secretKey, publishableKey })
  assertSafeKey(secretKey, { allowLive: live })

  const stripe = createStripe(secretKey)
  const account = await verifyAccount(stripe)
  log(`Stripe account: ${account.id} (${account.name})`)
  if (!skipConfirm && !await prompts.confirm(`Set up ${environment} on this Stripe account?`)) {
    throw new Error('Cancelled.')
  }

  const url = webhookUrl(backendOrigin)
  const storedSecret = env.get('STRIPE_WEBHOOK_SECRET')
  const webhook = await ensureWebhookEndpoint({
    stripe,
    url,
    environment,
    events: webhookEvents,
    storedSecret: isPlaceholder(storedSecret) ? undefined : storedSecret,
    confirm: prompts.confirm,
    skipConfirm,
    log,
  })

  const updates = { STRIPE_SECRET_KEY: secretKey, VITE_STRIPE_PUBLISHABLE_KEY: publishableKey }
  if (webhook.secret) {
    updates.STRIPE_WEBHOOK_SECRET = webhook.secret
  }
  try {
    writeEnvFileAtomic(envFile, upsertEnv(readEnvFile(envFile), updates))
  } catch (error) {
    const reason = redactSecrets(error instanceof Error ? error.message : error)
    throw new Error(`Could not write ${envFile}: ${reason}${webhook.secret ? ` The new webhook signing secret was not saved and Stripe shows it only once. Delete endpoint ${webhook.endpoint.id} in the Stripe Dashboard, fix the file, and run this script again.` : ''}`)
  }
  const keysWritten = Object.keys(updates)

  const catalogChanges = await sync({ stripe, frontendOrigin })

  log('')
  log('Summary')
  log(`  Account:  ${account.id} (${account.name})`)
  log(`  Endpoint: ${webhook.endpoint.id} ${url} (${webhook.action})`)
  log(`  Events:   ${webhookEvents.length}`)
  log(`  Catalog:  ${catalogChanges.length === 0 ? 'no changes' : catalogChanges.join('; ')}`)
  log(`  Written to ${envFile}: ${keysWritten.map(function show(key) { return `${key}=${maskSecret(updates[key])}` }).join(', ')}`)
  if (!webhook.secret) {
    log('  STRIPE_WEBHOOK_SECRET was not written. Add it by hand, or run this script again and approve the endpoint delete.')
  }
  log('')
  log('Next, load the values into Doppler (it syncs them to GitHub):')
  log(`  doppler secrets upload --config ${environment === 'production' ? 'prd' : 'stg'} ${envFile}`)
  return { account, webhook, keysWritten, catalogChanges }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const { default: Stripe } = await import('stripe')
  const { CATALOG } = await import('../src/payment/catalog.ts')
  const { STRIPE_WEBHOOK_EVENTS } = await import('../src/payment/webhook-events.ts')
  await runSetup(options, {
    createStripe: function createStripe(key) { return new Stripe(key) },
    prompts: createPrompts(),
    webhookEvents: STRIPE_WEBHOOK_EVENTS,
    syncCatalog: function sync(args) { return syncCatalog({ ...args, catalog: CATALOG }) },
    log: console.log,
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(function fail(error) {
    console.error(redactSecrets(error instanceof Error ? error.message : error))
    process.exit(1)
  })
}
