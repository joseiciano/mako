#!/usr/bin/env node
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]])
    return pairs
  }, []),
)
const port = process.env.VERIFY_PORT ?? '3000'
const api = process.env.VERIFY_API ?? 'http://localhost:8788'
const user = process.env.VERIFY_USER ?? 'learner@mako.test'
const label = args.label ?? 'run'
const routes = (args.routes ?? '/,/login,/register,/dashboard').split(',')
const widths = (args.widths ?? '390,1440,1920').split(',').map(Number)
const evidence =
  process.env.VERIFY_EVIDENCE ?? path.join(tmpdir(), 'mako-verify', label)
const tools =
  process.env.VERIFY_TOOLS ?? path.join(process.env.TMPDIR ?? tmpdir(), 'mako-verify-tools')
const { chromium } = createRequire(path.join(tools, 'x.js'))('playwright-core')
const base = `http://localhost:${port}`
mkdirSync(evidence, { recursive: true })

async function sessionCookies() {
  const response = await fetch(`${api}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    body: JSON.stringify({ email: user, password: 'LocalDevPassw0rd!' }),
  })
  if (!response.ok) throw new Error(`sign-in failed: ${response.status}`)
  return response.headers.getSetCookie().map(function parse(line) {
    const [pair, ...attributes] = line.split(';')
    const index = pair.indexOf('=')
    const flags = attributes.map((attribute) => attribute.trim().toLowerCase())
    return {
      name: pair.slice(0, index),
      value: pair.slice(index + 1),
      domain: 'localhost',
      path: '/',
      httpOnly: flags.includes('httponly'),
      secure: false,
      sameSite: 'Lax',
    }
  })
}

const slug = (route) => (route === '/' ? 'home' : route.replace(/\W+/g, '-').replace(/^-|-$/g, ''))

async function measure(page) {
  return page.evaluate(function inPage() {
    const style = getComputedStyle(document.body)
    return {
      title: document.title,
      background: style.backgroundColor,
      color: style.color,
      fontFamily: style.fontFamily,
      fontLoaded: document.fonts.check('16px Geist'),
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    }
  })
}

async function focusRing(page) {
  const rings = []
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(400)
    const info = await page.evaluate(function inPage() {
      const el = document.activeElement
      if (!el || el === document.body) return null
      const style = getComputedStyle(el)
      return {
        tag: el.tagName.toLowerCase(),
        name: el.getAttribute('aria-label') ?? el.getAttribute('name') ?? el.textContent?.trim().slice(0, 30) ?? '',
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
        outlineColor: style.outlineColor,
      }
    })
    if (info) rings.push(info)
  }
  return rings
}

async function reducedMotion(browser, cookies) {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' })
  const transitions = await page.evaluate(function inPage() {
    return [...document.querySelectorAll('a, button, input')].map((el) => ({
      tag: el.tagName.toLowerCase(),
      transition: getComputedStyle(el).transitionDuration,
    }))
  })
  await context.close()
  return transitions
}

const browser = await chromium.launch({ channel: 'chrome' })
const publicRoutes = ['/', '/login', '/register', '/privacy', '/terms']
const cookies = routes.every((route) => publicRoutes.includes(route)) ? [] : await sessionCookies()
const report = { base, label, pages: [], reducedMotion: [] }
let failed = false

for (const width of widths) {
  for (const route of routes) {
    const authed = !publicRoutes.includes(route)
    const context = await browser.newContext({ viewport: { width, height: 900 } })
    if (authed) await context.addCookies(cookies)
    const page = await context.newPage()
    const consoleErrors = []
    const failedRequests = []
    page.on('pageerror', (error) => consoleErrors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
        consoleErrors.push(message.text())
      }
    })
    page.on('response', (response) => {
      if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) {
        failedRequests.push(`${response.status()} ${response.url()}`)
      }
    })
    const entry = { route, width, authed }
    try {
      const response = await page.goto(base + route, { waitUntil: 'networkidle', timeout: 60000 })
      entry.status = response?.status()
      entry.finalUrl = page.url()
      Object.assign(entry, await measure(page))
      if (route === '/login') entry.focus = await focusRing(page)
      entry.screenshot = path.join(evidence, `${slug(route)}-${width}.png`)
      await page.screenshot({ path: entry.screenshot, fullPage: true })
    } catch (error) {
      entry.error = String(error)
    }
    entry.consoleErrors = consoleErrors
    entry.failedRequests = failedRequests
    if (entry.error || entry.overflowX || consoleErrors.length || failedRequests.length) failed = true
    report.pages.push(entry)
    await context.close()
  }
}

report.reducedMotion = await reducedMotion(browser, cookies)
await browser.close()
const reportPath = path.join(evidence, 'report.json')
writeFileSync(reportPath, JSON.stringify(report, null, 2))
process.stdout.write(`${reportPath}\n${failed ? 'FAIL' : 'OK'}\n`)
process.exit(failed ? 1 : 0)
