// Read and update a KEY=VALUE env file in place. Used by setup-stripe-env.mjs.
// Every other line, comment, and the key order stay as they are; missing keys
// are appended; the write is a temp file plus rename with mode 0600.

import { execFileSync } from 'node:child_process'
import { accessSync, chmodSync, constants, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const ASSIGNMENT = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)=(.*)$/

function unquote(raw) {
  const value = raw.trim()
  const first = value[0]
  if (first === '"' || first === "'") {
    const close = value.indexOf(first, 1)
    if (close > 0 && (close === value.length - 1 || /^\s+#/.test(value.slice(close + 1)))) {
      return value.slice(1, close)
    }
  }
  if ((first === '"' || first === "'") && value.length >= 2 && value.endsWith(first)) {
    return value.slice(1, -1)
  }
  return value.replace(/\s+#.*$/, '')
}

export function parseEnv(text) {
  const values = new Map()
  for (const line of text.split('\n')) {
    const match = ASSIGNMENT.exec(line.replace(/\r$/, ''))
    if (match) {
      values.set(match[2], unquote(match[3]))
    }
  }
  return values
}

export function isPlaceholder(value) {
  const candidate = value?.trim() ?? ''
  return candidate === '' || /placeholder|local-dev-only|\.\.\.|[<>]|changeme/i.test(candidate)
}

// The last assignment of a key wins when the file is sourced, so that is the line to replace.
export function upsertEnv(text, updates) {
  const lines = text.split('\n')
  const pending = new Map(Object.entries(updates))
  for (const [key, value] of pending) {
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const cr = lines[index].endsWith('\r') ? '\r' : ''
      const match = ASSIGNMENT.exec(cr ? lines[index].slice(0, -1) : lines[index])
      if (match && match[2] === key) {
        lines[index] = `${match[1]}${key}=${value}${cr}`
        pending.delete(key)
        break
      }
    }
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  let result = lines.join('\n')
  if (pending.size > 0) {
    if (result !== '' && !result.endsWith('\n')) {
      result += eol
    }
    for (const [key, value] of pending) {
      result += `${key}=${value}${eol}`
    }
  }
  return result
}

export function readEnvFile(path) {
  return readFileSync(path, 'utf8')
}

export function assertGitignored(path) {
  const target = realpathSync(path)
  try {
    execFileSync('git', ['check-ignore', '-q', '--', basename(target)], { cwd: dirname(target), stdio: 'ignore' })
  } catch {
    throw new Error(`Refusing to write ${path}: git does not report it as ignored. Use a gitignored env file such as .env.staging.`)
  }
}

export function assertWritable(path) {
  const target = realpathSync(path)
  try {
    accessSync(target, constants.W_OK)
    accessSync(dirname(target), constants.W_OK)
  } catch {
    throw new Error(`Cannot write ${path}: the file and its directory must be writable. Fix this before running, because Stripe shows a signing secret only once.`)
  }
}

export function writeEnvFileAtomic(path, text) {
  const target = realpathSync(path)
  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`)
  try {
    writeFileSync(temp, text, { mode: 0o600, flag: 'wx' })
    chmodSync(temp, 0o600)
    renameSync(temp, target)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
