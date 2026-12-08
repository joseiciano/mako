import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseArgs, runSetup } from './setup-stripe-env.mjs'
import { assertWritable, parseEnv, upsertEnv } from './stripe-env-file.mjs'
import { createPrompts as createTerminalPrompts } from './stripe-env-prompts.mjs'
import { assertKeyModes, maskSecret, resolveOrigins } from './stripe-env-steps.mjs'

const EVENTS = ['invoice.paid', 'customer.subscription.updated']
const TEST_SK = 'sk_' + 'test_abcdefghijklmnopqrstuvwxyz1234'
const TEST_PK = 'pk_test_abcdefghijklmnopqrstuvwxyz5678'
const LIVE_SK = 'sk_' + 'live_abcdefghijklmnopqrstuvwxyz9999'
const LIVE_PK = 'pk_live_abcdefghijklmnopqrstuvwxyz0000'
const NEW_WHSEC = 'whsec_newsecretvaluenewsecretvalue4321'
const OLD_WHSEC = 'whsec_oldsecretvalueoldsecretvalue8765'
const STAGING_URL = 'https://api-staging.example.test/api/payments/webhook'

type FakeEndpoint = { id: string; url: string; enabled_events: string[]; status?: string }

function createFakeStripe(endpoints: FakeEndpoint[] = [], pageSize = 100) {
  const calls = { creates: [] as { params: Record<string, unknown>; options: { idempotencyKey: string } }[], updates: [] as { id: string; params: Record<string, unknown> }[], deletes: [] as string[], lists: 0 }
  const stripe = {
    accounts: {
      async retrieveCurrent() {
        return { id: 'acct_123', settings: { dashboard: { display_name: 'Mako Test' } } }
      },
    },
    webhookEndpoints: {
      async list(params: { limit: number; starting_after?: string }) {
        calls.lists += 1
        const start = params.starting_after ? endpoints.findIndex(function match(e) { return e.id === params.starting_after }) + 1 : 0
        const data = endpoints.slice(start, start + pageSize)
        return { data, has_more: start + pageSize < endpoints.length }
      },
      async create(params: Record<string, unknown>, options: { idempotencyKey: string }) {
        calls.creates.push({ params, options })
        const created = { id: `we_new${calls.creates.length}`, url: String(params.url), enabled_events: params.enabled_events as string[], secret: NEW_WHSEC }
        endpoints.push(created)
        return created
      },
      async update(id: string, params: Record<string, unknown>) {
        calls.updates.push({ id, params })
        return { id }
      },
      async del(id: string) {
        calls.deletes.push(id)
        const index = endpoints.findIndex(function match(e) { return e.id === id })
        endpoints.splice(index, 1)
        return { id, deleted: true }
      },
    },
  }
  return { stripe, calls }
}

type PromptScript = { secrets?: string[]; confirms?: boolean[] }

function createPrompts(script: PromptScript = {}) {
  const questions: string[] = []
  const secrets = [...(script.secrets ?? [])]
  const confirms = [...(script.confirms ?? [])]
  return {
    questions,
    prompts: {
      async secret(question: string) {
        questions.push(question)
        return secrets.shift() ?? ''
      },
      async confirm(question: string) {
        questions.push(question)
        return confirms.shift() ?? false
      },
    },
  }
}

let dir: string

function git(...args: string[]) {
  execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
}

function writeEnv(contents: string, name = '.env.staging') {
  const path = join(dir, name)
  writeFileSync(path, contents)
  return path
}

const baseEnv = [
  '# staging env',
  'FRONTEND_ORIGIN=https://staging.example.test',
  'BETTER_AUTH_URL=https://api-staging.example.test/some/path',
  'OTHER=keep me',
  '',
].join('\n')

beforeEach(function setup() {
  dir = mkdtempSync(join(tmpdir(), 'stripe-setup-'))
  git('init', '-q')
  writeFileSync(join(dir, '.gitignore'), '.env.*\n')
})

afterEach(function teardown() {
  rmSync(dir, { recursive: true, force: true })
})

function deps(stripe: unknown, prompts: unknown, extra: Record<string, unknown> = {}) {
  const log: string[] = []
  const syncCalls: Record<string, unknown>[] = []
  return {
    log,
    syncCalls,
    deps: {
      createStripe: function createStripe() { return stripe },
      prompts,
      webhookEvents: EVENTS,
      syncCatalog: async function syncCatalog(args: Record<string, unknown>) { syncCalls.push(args); return ['created price price_1 for mako_credits_5'] },
      log: function write(line: string) { log.push(line) },
      ...extra,
    },
  }
}

describe('key and mode validation', function keyModes() {
  it('accepts test keys for staging', function stagingTest() {
    expect(() => assertKeyModes({ environment: 'staging', live: false, secretKey: TEST_SK, publishableKey: TEST_PK })).not.toThrow()
    expect(() => assertKeyModes({ environment: 'staging', live: false, secretKey: 'rk_' + 'test_restrictedkey123456', publishableKey: TEST_PK })).not.toThrow()
  })

  it('refuses live keys for staging', function stagingLive() {
    expect(() => assertKeyModes({ environment: 'staging', live: true, secretKey: LIVE_SK, publishableKey: LIVE_PK })).toThrow(/test/)
  })

  it('refuses test keys for production, even with --live', function productionTest() {
    expect(() => assertKeyModes({ environment: 'production', live: true, secretKey: TEST_SK, publishableKey: TEST_PK })).toThrow(/live/)
    expect(() => assertKeyModes({ environment: 'production', live: true, secretKey: LIVE_SK, publishableKey: TEST_PK })).toThrow(/pk_live_/)
  })

  it('refuses live keys without --live', function productionNoLive() {
    expect(() => assertKeyModes({ environment: 'production', live: false, secretKey: LIVE_SK, publishableKey: LIVE_PK })).toThrow(/--live/)
  })

  it('accepts live keys with --live', function productionLive() {
    expect(() => assertKeyModes({ environment: 'production', live: true, secretKey: LIVE_SK, publishableKey: LIVE_PK })).not.toThrow()
  })
})

describe('origin validation', function origins() {
  it('refuses a missing BETTER_AUTH_URL', function missingBackend() {
    expect(() => resolveOrigins({ environment: 'staging', backendUrl: '', frontendOrigin: 'https://f.example.test' })).toThrow(/BETTER_AUTH_URL/)
  })

  it('refuses a missing FRONTEND_ORIGIN', function missingFrontend() {
    expect(() => resolveOrigins({ environment: 'staging', backendUrl: 'https://b.example.test', frontendOrigin: undefined })).toThrow(/FRONTEND_ORIGIN/)
  })

  it('requires https in production for both origins', function productionHttps() {
    expect(() => resolveOrigins({ environment: 'production', backendUrl: 'http://b.example.test', frontendOrigin: 'https://f.example.test' })).toThrow(/https/)
    expect(() => resolveOrigins({ environment: 'production', backendUrl: 'https://b.example.test', frontendOrigin: 'http://f.example.test' })).toThrow(/https/)
  })

  it('allows http in staging and reduces the backend URL to its origin', function stagingHttp() {
    expect(resolveOrigins({ environment: 'staging', backendUrl: 'http://b.example.test:8787/path?x=1', frontendOrigin: 'http://localhost:3000/' }))
      .toEqual({ backendOrigin: 'http://b.example.test:8787', frontendOrigin: 'http://localhost:3000' })
  })
})

describe('loopback backend', function loopback() {
  it.each(['http://localhost:8787', 'http://api.localhost', 'http://127.0.0.1:8787', 'http://[::1]:8787', 'http://0.0.0.0:8787'])('staging rejects %s', function rejects(backendUrl) {
    expect(() => resolveOrigins({ environment: 'staging', backendUrl, frontendOrigin: 'https://f.example.test' })).toThrow(/cannot reach/)
  })
})

describe('loopback lookalikes', function lookalikes() {
  it('allows a public domain that starts with 127.', function publicDomain() {
    expect(resolveOrigins({ environment: 'staging', backendUrl: 'https://127.example.test', frontendOrigin: 'https://f.example.test' }).backendOrigin).toBe('https://127.example.test')
  })
})

describe('env file writer', function envWriter() {
  it('replaces existing keys, keeps other lines and comments, and appends missing keys', function upsert() {
    const text = '# top\nA=1\n\n# note\nexport STRIPE_SECRET_KEY=old\nB=two words\n'
    const result = upsertEnv(text, { STRIPE_SECRET_KEY: 'new', STRIPE_WEBHOOK_SECRET: 'whsec_x' })
    expect(result).toBe('# top\nA=1\n\n# note\nexport STRIPE_SECRET_KEY=new\nB=two words\nSTRIPE_WEBHOOK_SECRET=whsec_x\n')
  })

  it('adds a newline before appending to a file without a trailing newline', function noTrailingNewline() {
    expect(upsertEnv('A=1', { B: '2' })).toBe('A=1\nB=2\n')
  })

  it('keeps CRLF line endings on replaced and appended lines', function crlf() {
    expect(upsertEnv('A=1\r\nSTRIPE_SECRET_KEY=old\r\n', { STRIPE_SECRET_KEY: 'new', B: '2' })).toBe('A=1\r\nSTRIPE_SECRET_KEY=new\r\nB=2\r\n')
  })

  it('strips quotes from a quoted value followed by an inline comment', function quotedComment() {
    expect(parseEnv('A="sk_test_abc" # staging\nB=\'x # y\'\n').get('A')).toBe('sk_' + 'test_abc')
    expect(parseEnv('B=\'x # y\'\n').get('B')).toBe('x # y')
  })

  it('parses quoted values and the last assignment wins', function parse() {
    const values = parseEnv('A="quoted"\nA=\'single\'\nexport B=plain\nD=value # note\n# C=comment\n')
    expect(values.get('A')).toBe('single')
    expect(values.get('B')).toBe('plain')
    expect(values.get('D')).toBe('value')
    expect(values.has('C')).toBe(false)
  })
})

describe('runSetup', function runSetupSuite() {
  it('creates the endpoint, stores its secret, writes the keys, and syncs the catalog', async function createFlow() {
    const path = writeEnv(baseEnv)
    const { stripe, calls } = createFakeStripe()
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    const { deps: d, log, syncCalls } = deps(stripe, prompts)

    const summary = await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, d)

    expect(calls.creates).toHaveLength(1)
    expect(calls.creates[0].params).toMatchObject({
      url: STAGING_URL,
      enabled_events: EVENTS,
      metadata: { managed_by: 'mako', environment: 'staging' },
    })
    expect(calls.creates[0].params.description).toEqual(expect.any(String))
    expect(calls.creates[0].options.idempotencyKey).toEqual(expect.any(String))
    const written = parseEnv(readFileSync(path, 'utf8'))
    expect(written.get('STRIPE_WEBHOOK_SECRET')).toBe(NEW_WHSEC)
    expect(written.get('STRIPE_SECRET_KEY')).toBe(TEST_SK)
    expect(written.get('VITE_STRIPE_PUBLISHABLE_KEY')).toBe(TEST_PK)
    expect(readFileSync(path, 'utf8').startsWith('# staging env\nFRONTEND_ORIGIN=')).toBe(true)
    expect(written.get('OTHER')).toBe('keep me')
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(syncCalls).toEqual([{ stripe, frontendOrigin: 'https://staging.example.test' }])
    expect(summary.account.id).toBe('acct_123')
    expect(log.join('\n')).toContain('doppler secrets upload --config stg')
  })

  it('reuses an existing endpoint, updates its events, and keeps the stored secret', async function reuseFlow() {
    const path = writeEnv(`${baseEnv}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`)
    const { stripe, calls } = createFakeStripe([
      { id: 'we_other', url: 'https://elsewhere.example.test/hook', enabled_events: ['*'] },
      { id: 'we_mine', url: STAGING_URL, enabled_events: ['invoice.paid'] },
    ], 1)
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    const { deps: d } = deps(stripe, prompts)

    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, d)

    expect(calls.lists).toBe(2)
    expect(calls.creates).toHaveLength(0)
    expect(calls.deletes).toHaveLength(0)
    expect(calls.updates).toEqual([{ id: 'we_mine', params: { enabled_events: EVENTS, disabled: false } }])
    expect(parseEnv(readFileSync(path, 'utf8')).get('STRIPE_WEBHOOK_SECRET')).toBe(OLD_WHSEC)
  })

  it('does not update an endpoint whose events already match', async function unchangedFlow() {
    const path = writeEnv(`${baseEnv}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`)
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: [...EVENTS].reverse() }])
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)
    expect(calls.updates).toHaveLength(0)
  })

  it('re-enables a disabled endpoint even when its events match', async function disabledFlow() {
    const path = writeEnv(`${baseEnv}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`)
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS, status: 'disabled' }])
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)
    expect(calls.updates).toEqual([{ id: 'we_mine', params: { enabled_events: EVENTS, disabled: false } }])
  })

  it('leaves the endpoint untouched when the operator declines the delete', async function declineFlow() {
    const path = writeEnv(baseEnv)
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: ['invoice.paid'] }])
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [false] })
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)
    expect(calls.updates).toHaveLength(0)
    expect(calls.deletes).toHaveLength(0)
  })

  it('never deletes an endpoint with no stored secret unless the operator confirms', async function noDeleteWithoutConfirm() {
    const path = writeEnv(baseEnv)
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS }])
    const { prompts, questions } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [] })
    const { deps: d, log } = deps(stripe, prompts)

    const summary = await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, d)

    expect(questions.some(function asked(q) { return /delete/i.test(q) })).toBe(true)
    expect(calls.deletes).toHaveLength(0)
    expect(calls.creates).toHaveLength(0)
    expect(parseEnv(readFileSync(path, 'utf8')).has('STRIPE_WEBHOOK_SECRET')).toBe(false)
    expect(summary.keysWritten).not.toContain('STRIPE_WEBHOOK_SECRET')
    expect(log.join('\n')).toMatch(/only when it creates/i)
  })

  it('deletes and recreates the endpoint after confirmation, with a fresh idempotency key', async function recreateFlow() {
    const path = writeEnv(baseEnv)
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS }])
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [true] })

    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)

    expect(calls.deletes).toEqual(['we_mine'])
    expect(calls.creates).toHaveLength(1)
    expect(calls.creates[0].options.idempotencyKey).toEqual(expect.any(String))
    expect(parseEnv(readFileSync(path, 'utf8')).get('STRIPE_WEBHOOK_SECRET')).toBe(NEW_WHSEC)
  })

  it('asks before keeping the stored webhook secret in staging without --yes, and recreates on no', async function keepAsk() {
    const path = writeEnv(`${baseEnv}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`)
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS }])
    const { prompts, questions } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [true, false, true] })
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: false }, deps(stripe, prompts).deps)
    expect(questions.some(function keep(q) { return /^Keep STRIPE_WEBHOOK_SECRET/.test(q) })).toBe(true)
    expect(calls.deletes).toEqual(['we_mine'])
    expect(parseEnv(readFileSync(path, 'utf8')).get('STRIPE_WEBHOOK_SECRET')).toBe(NEW_WHSEC)
  })

  it('does not ask about the stored webhook secret in staging with --yes', async function keepYes() {
    const path = writeEnv(`${baseEnv}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`)
    const { stripe } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS }])
    const { prompts, questions } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)
    expect(questions.some(function keep(q) { return /^Keep STRIPE_WEBHOOK_SECRET/.test(q) })).toBe(false)
  })

  it('still returns and stores the new secret when deleting the old endpoint fails', async function delFails() {
    const path = writeEnv(baseEnv)
    const { stripe } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS }])
    stripe.webhookEndpoints.del = async function fail() { throw new Error('rate limited') }
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [true] })
    const { deps: d, log } = deps(stripe, prompts)
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, d)
    expect(parseEnv(readFileSync(path, 'utf8')).get('STRIPE_WEBHOOK_SECRET')).toBe(NEW_WHSEC)
    expect(log.join('\n')).toMatch(/by hand/)
  })

  it('refuses to guess when two endpoints share the URL', async function duplicates() {
    const path = writeEnv(`${baseEnv}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`)
    const { stripe, calls } = createFakeStripe([{ id: 'we_a', url: STAGING_URL, enabled_events: EVENTS }, { id: 'we_b', url: STAGING_URL, enabled_events: EVENTS }])
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    await expect(runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)).rejects.toThrow(/we_a, we_b/)
    expect(calls.updates).toHaveLength(0)
  })

  it('warns when a declined endpoint is disabled', async function warnDisabled() {
    const path = writeEnv(baseEnv)
    const { stripe } = createFakeStripe([{ id: 'we_mine', url: STAGING_URL, enabled_events: EVENTS, status: 'disabled' }])
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [false] })
    const { deps: d, log } = deps(stripe, prompts)
    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, d)
    expect(log.join('\n')).toMatch(/Warning: we_mine is disabled/)
  })

  it('refuses a file that git does not ignore, before any Stripe call', async function notIgnored() {
    const path = writeEnv(baseEnv, 'env.staging.txt')
    const { stripe, calls } = createFakeStripe()
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })

    await expect(runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)).rejects.toThrow(/ignored/)

    expect(calls.creates).toHaveLength(0)
    expect(readFileSync(path, 'utf8')).toBe(baseEnv)
  })

  it('refuses test keys for production before any Stripe call', async function productionTestKeys() {
    const path = writeEnv(baseEnv.replace(/staging/g, 'prod'), '.env.production')
    const { stripe, calls } = createFakeStripe()
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    const sync = deps(stripe, prompts)

    await expect(runSetup({ environment: 'production', envFile: path, live: true, yes: true }, sync.deps)).rejects.toThrow(/live/)

    expect(calls.creates).toHaveLength(0)
    expect(sync.syncCalls).toHaveLength(0)
  })

  it('stops when the operator declines the account confirmation', async function declineAccount() {
    const path = writeEnv(baseEnv)
    const { stripe, calls } = createFakeStripe()
    const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK], confirms: [false] })

    await expect(runSetup({ environment: 'staging', envFile: path, live: false, yes: false }, deps(stripe, prompts).deps)).rejects.toThrow(/Cancelled/)

    expect(calls.creates).toHaveLength(0)
    expect(readFileSync(path, 'utf8')).toBe(baseEnv)
  })

  it('keeps stored keys when the operator confirms and skips the secret prompts', async function keepStored() {
    const path = writeEnv(`${baseEnv}STRIPE_SECRET_KEY=${TEST_SK}\nVITE_STRIPE_PUBLISHABLE_KEY=${TEST_PK}\n`)
    const { stripe } = createFakeStripe()
    const { prompts, questions } = createPrompts({ confirms: [true, true] })

    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)

    expect(questions.filter(function secretAsk(q) { return /^Stripe (secret|publishable) key$/.test(q) })).toHaveLength(0)
    expect(questions.join('\n')).not.toContain(TEST_SK)
  })

  it('treats placeholder values in the file as unset and prompts', async function placeholderPrompts() {
    const path = writeEnv(`${baseEnv}STRIPE_SECRET_KEY=sk_test_...\nVITE_STRIPE_PUBLISHABLE_KEY=\n`)
    const { stripe } = createFakeStripe()
    const { prompts, questions } = createPrompts({ secrets: [TEST_SK, TEST_PK] })

    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)

    expect(questions.filter(function secretAsk(q) { return /^Stripe (secret|publishable) key$/.test(q) })).toHaveLength(2)
  })

  it('never prints a full secret', async function masksSecrets() {
    const path = writeEnv(baseEnv)
    const { stripe } = createFakeStripe()
    const { prompts, questions } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
    const { deps: d, log } = deps(stripe, prompts)

    await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, d)

    const output = [...log, ...questions].join('\n')
    for (const secret of [TEST_SK, TEST_PK, NEW_WHSEC]) {
      expect(output).not.toContain(secret)
    }
    expect(output).toContain(maskSecret(TEST_SK))
    expect(output).toContain(maskSecret(NEW_WHSEC))
  })

  it('passes the live flag to the catalog key check', async function liveFlagPassthrough() {
    const path = writeEnv(baseEnv.replace(/staging/g, 'prod'), '.env.production')
    const { stripe } = createFakeStripe()
    const { prompts } = createPrompts({ secrets: [LIVE_SK, LIVE_PK], confirms: [true] })
    const sync = deps(stripe, prompts)

    await runSetup({ environment: 'production', envFile: path, live: true, yes: true }, sync.deps)

    expect(sync.syncCalls).toHaveLength(1)
  })
})

describe('production confirmations', function productionConfirms() {
  it('still prompts for stored keys and the account with --yes', async function productionYes() {
    const path = writeEnv(`${baseEnv.replace(/staging/g, 'prod')}STRIPE_SECRET_KEY=${LIVE_SK}\nVITE_STRIPE_PUBLISHABLE_KEY=${LIVE_PK}\n`, '.env.production')
    const { stripe } = createFakeStripe()
    const { prompts, questions } = createPrompts({ confirms: [true, true, true] })

    await runSetup({ environment: 'production', envFile: path, live: true, yes: true }, deps(stripe, prompts).deps)

    expect(questions.filter(function keep(q) { return /^Keep the/.test(q) })).toHaveLength(2)
    expect(questions.some(function account(q) { return /^Set up production/.test(q) })).toBe(true)
  })

  it('asks about the stored webhook secret in production even with --yes', async function productionKeepAsk() {
    const path = writeEnv(`${baseEnv.replace(/staging/g, 'prod')}STRIPE_WEBHOOK_SECRET=${OLD_WHSEC}\n`, '.env.production')
    const { stripe, calls } = createFakeStripe([{ id: 'we_mine', url: 'https://api-prod.example.test/api/payments/webhook', enabled_events: EVENTS }])
    const { prompts, questions } = createPrompts({ secrets: [LIVE_SK, LIVE_PK], confirms: [true, true] })
    await runSetup({ environment: 'production', envFile: path, live: true, yes: true }, deps(stripe, prompts).deps)
    expect(questions.some(function keep(q) { return /^Keep STRIPE_WEBHOOK_SECRET/.test(q) })).toBe(true)
    expect(calls.deletes).toHaveLength(0)
  })

  it('stops in production with --yes when the account is declined', async function productionDecline() {
    const path = writeEnv(baseEnv.replace(/staging/g, 'prod'), '.env.production')
    const { stripe, calls } = createFakeStripe()
    const { prompts } = createPrompts({ secrets: [LIVE_SK, LIVE_PK], confirms: [false] })
    await expect(runSetup({ environment: 'production', envFile: path, live: true, yes: true }, deps(stripe, prompts).deps)).rejects.toThrow(/Cancelled/)
    expect(calls.creates).toHaveLength(0)
  })
})

describe('endpoint rerun after a Dashboard delete', function rerunSuite() {
  it('creates a new endpoint with a new idempotency key', async function rerun() {
    const endpoints: FakeEndpoint[] = []
    const { stripe, calls } = createFakeStripe(endpoints)
    for (let run = 0; run < 2; run += 1) {
      const path = writeEnv(baseEnv)
      const { prompts } = createPrompts({ secrets: [TEST_SK, TEST_PK] })
      await runSetup({ environment: 'staging', envFile: path, live: false, yes: true }, deps(stripe, prompts).deps)
      endpoints.length = 0
    }
    expect(calls.creates).toHaveLength(2)
    expect(calls.creates[0].options.idempotencyKey).not.toBe(calls.creates[1].options.idempotencyKey)
  })
})

describe('maskSecret', function maskSuite() {
  it('shows only the prefix and the last four characters', function mask() {
    expect(maskSecret(LIVE_SK)).toBe('sk_live_...9999')
    expect(maskSecret(NEW_WHSEC)).toBe('whsec_...4321')
  })

  it('hides short values entirely', function maskShort() {
    expect(maskSecret('abc')).toBe('****')
  })
})

describe('parseArgs', function argsSuite() {
  it('parses environment, file, and flags', function parse() {
    expect(parseArgs(['staging', '.env.staging', '--live', '--yes'])).toEqual({ environment: 'staging', envFile: '.env.staging', live: true, yes: true })
  })

  it('rejects a bad environment, a missing file, and unknown flags', function reject() {
    expect(() => parseArgs([])).toThrow(/Usage/)
    expect(() => parseArgs(['dev', '.env'])).toThrow(/Usage/)
    expect(() => parseArgs(['staging'])).toThrow(/Usage/)
    expect(() => parseArgs(['staging', '.env', '--force'])).toThrow(/Usage/)
  })
})

describe('assertWritable', function writableSuite() {
  it('accepts a writable file and refuses a read-only one', function writable() {
    const path = writeEnv(baseEnv)
    expect(() => assertWritable(path)).not.toThrow()
    chmodSync(path, 0o444)
    if (process.getuid?.() === 0) {
      return
    }
    expect(() => assertWritable(path)).toThrow(/must be writable/)
  })
})

describe('terminal confirm', function terminalConfirm() {
  it('rejects with Cancelled when the input closes before an answer', async function closeInput() {
    const tty = { stdin: Object.getOwnPropertyDescriptor(process.stdin, 'isTTY'), stdout: Object.getOwnPropertyDescriptor(process.stdout, 'isTTY') }
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true })
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true })
    try {
      const pending = createTerminalPrompts().confirm('Continue?')
      process.stdin.emit('end')
      await expect(pending).rejects.toThrow(/Cancelled/)
    } finally {
      for (const [stream, saved] of [[process.stdin, tty.stdin], [process.stdout, tty.stdout]] as const) {
        if (saved) { Object.defineProperty(stream, 'isTTY', saved) } else { delete (stream as { isTTY?: boolean }).isTTY }
      }
    }
  })

  it('drops escape sequences from secret input', async function stripEscapes() {
    const tty = { stdin: Object.getOwnPropertyDescriptor(process.stdin, 'isTTY'), stdout: Object.getOwnPropertyDescriptor(process.stdout, 'isTTY') }
    const stdin = process.stdin as unknown as { setRawMode?: (mode: boolean) => void }
    const rawMode = stdin.setRawMode
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true })
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true })
    stdin.setRawMode = function noop() {}
    const write = process.stdout.write
    process.stdout.write = function silent() { return true } as typeof process.stdout.write
    try {
      const pending = createTerminalPrompts().secret('Key')
      process.stdin.emit('data', 'sk_\u001b[200~test\u001b[A_key\r')
      await expect(pending).resolves.toBe('sk_' + 'test_key')
    } finally {
      process.stdout.write = write
      stdin.setRawMode = rawMode
      for (const [stream, saved] of [[process.stdin, tty.stdin], [process.stdout, tty.stdout]] as const) {
        if (saved) { Object.defineProperty(stream, 'isTTY', saved) } else { delete (stream as { isTTY?: boolean }).isTTY }
      }
    }
  })
})
