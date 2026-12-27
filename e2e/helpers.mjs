// Shared plumbing for the browser journey tests: starts the whole product on one port
// (e2e/server.mts: the real API on a throwaway MariaDB database plus the built frontend),
// opens Chromium, and reads the in-memory mailbox.
//
// Needs, from outside the repo:
//   CHROMIUM_PATH   path to a Chromium/Chrome binary
//   CHROMIUM_ARGS   optional extra launch switches, separated by spaces
// and a reachable MariaDB in DATABASE_URL (root .env) whose user may use the `axor_e2e` database.
// The staff password is generated per run; nothing secret is stored in the repo.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))

export const chromiumPath = process.env.CHROMIUM_PATH ?? ''
/** node:test `skip` value: a reason when the browser is missing, otherwise false. */
export const skipReason = chromiumPath === '' ? 'CHROMIUM_PATH is not set (see e2e/README.md)' : false

const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4173)
const MAILBOX_PORT = Number(process.env.E2E_MAILBOX_PORT ?? 4175)
/** Where the server really listens. */
export const serverOrigin = `http://127.0.0.1:${WEB_PORT}`
/**
 * The address the browser is given. Normally the server itself. Some managed browsers refuse to
 * open loopback addresses; for those, set E2E_BROWSER_ORIGIN (for example https://axor.test) and
 * every request the page makes to that origin is answered by this test process, which passes it
 * to the server. The browser's own settings are left as they are.
 */
export const origin = process.env.E2E_BROWSER_ORIGIN ?? serverOrigin

const DROP_REQUEST = new Set(['host', 'content-length', 'accept-encoding', 'connection', 'cookie'])
const DROP_RESPONSE = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie'])

async function relay(context) {
  if (origin === serverOrigin) return
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const headers = {}
    for (const [name, value] of Object.entries(await request.allHeaders())) {
      if (!DROP_REQUEST.has(name) && !name.startsWith(':')) headers[name] = value
    }
    if (headers.origin !== undefined) headers.origin = serverOrigin
    if (headers.referer !== undefined) headers.referer = headers.referer.replace(origin, serverOrigin)
    const cookies = await context.cookies(request.url())
    if (cookies.length > 0) headers.cookie = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
    const method = request.method()
    const answer = await fetch(request.url().replace(origin, serverOrigin), {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : (request.postDataBuffer() ?? undefined),
      redirect: 'manual',
    })
    const responseHeaders = {}
    for (const [name, value] of answer.headers) {
      if (!DROP_RESPONSE.has(name)) responseHeaders[name] = value
    }
    const setCookie = answer.headers.getSetCookie()
    if (setCookie.length > 0) responseHeaders['set-cookie'] = setCookie.join('\n')
    await route.fulfill({ status: answer.status, headers: responseHeaders, body: Buffer.from(await answer.arrayBuffer()) })
  })
}

/** A password that passes the server's policy: long, mixed, no repeats or sequences. */
export function newPassword() {
  return `Qx7!${randomBytes(12).toString('base64url')}-vT4`
}

export const staff = { email: 'staff.owner@axor-e2e.example', password: newPassword() }
/** Seeded by e2e/server.mts: a company with no optional data, an owner and a read-only member. */
export const bareCompany = { name: 'دلتا للتوريدات', owner: 'owner@delta-e2e.example', viewer: 'viewer@delta-e2e.example', password: newPassword() }

/**
 * Starts the server and resolves once it prints "ready". Returns a stop function. Same command as
 * `pnpm e2e:server`, but without pnpm in between: one process to stop, on Windows too.
 */
export async function startServer(extraEnv = {}) {
  const child = spawn(process.execPath, ['--import', 'tsx', '--env-file-if-exists=../.env', '../e2e/server.mts'], {
    cwd: path.resolve(here, '../backend'),
    env: {
      ...process.env,
      ...extraEnv,
      E2E_DATABASE: process.env.E2E_DATABASE ?? 'axor_e2e',
      E2E_STAFF_EMAIL: staff.email,
      E2E_STAFF_PASSWORD: staff.password,
      E2E_BARE_PASSWORD: bareCompany.password,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const exited = new Promise((resolve) => child.once('exit', resolve))
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`e2e server did not start in 120s:\n${output}`)), 120_000)
    const onData = (chunk) => {
      output += chunk.toString()
      if (output.includes('e2e-server: ready')) {
        clearTimeout(timer)
        resolve()
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`e2e server exited with code ${code}:\n${output}`))
    })
  })
  return async () => {
    child.kill('SIGTERM')
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))])
  }
}

/**
 * Rewrites the public pages in frontend/dist the way a production build does when it is given the
 * API (ADR-0055): with `withData` the HTML carries the catalog and site content the server holds
 * right now; without it the pages go back to the data-free shells a plain `pnpm build` writes, so
 * the journeys never leave their own test data behind in dist/.
 */
export async function prerender(withData) {
  const env = { ...process.env }
  if (withData) env.PRERENDER_API_ORIGIN = serverOrigin
  else delete env.PRERENDER_API_ORIGIN
  const child = spawn(process.execPath, [path.resolve(here, '../frontend/scripts/prerender.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk.toString()))
  child.stderr.on('data', (chunk) => (output += chunk.toString()))
  const code = await new Promise((resolve) => child.on('exit', resolve))
  if (code !== 0) throw new Error(`prerender failed (${code}):\n${output}`)
}

export async function launchBrowser() {
  const { chromium } = require('playwright-core')
  return chromium.launch({
    executablePath: chromiumPath,
    args: ['--no-sandbox', ...(process.env.CHROMIUM_ARGS ?? '').split(' ').filter((arg) => arg !== '')],
  })
}

/**
 * A fresh visitor (own cookies). `problems` collects what must stay empty on every journey:
 * Content Security Policy violations, uncaught page errors, and console errors other than a
 * failed API call the test itself provokes (wrong password, missing session).
 */
export async function newVisitor(browser, { width = 1280, height = 900, javaScript = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', javaScriptEnabled: javaScript })
  await relay(context)
  // Marketing photos live on outside hosts; the journeys must not depend on the internet.
  await context.route(/^https:\/\/images\.(unsplash|pexels)\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') }),
  )
  const page = await context.newPage()
  const problems = []
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__csp.push(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    if (/Failed to load resource/.test(message.text()) && /\/api\/v1\//.test(message.location().url ?? '')) return
    problems.push(`console: ${message.text()}`)
  })
  const cspViolations = () => page.evaluate(() => window.__csp ?? [])
  return { context, page, problems, cspViolations }
}

/** The address for a target: a hash route (`#/login`) lives in the application at /app, a path (`/plans`) is a public page (ADR-0055). */
export function urlOf(target) {
  return target.startsWith('#') ? `${origin}/app${target}` : `${origin}${target}`
}

/** Opens a public page by its path (`/plans`) or an application screen by its hash route (`#/members`). */
export async function go(page, target) {
  await page.goto(urlOf(target), { waitUntil: 'load' })
}

/** Waits until the address bar shows this public path (ignores the query part). */
export async function waitForPath(page, pathname, timeout = 15_000) {
  await page.waitForFunction((wanted) => window.location.pathname === wanted, pathname, { timeout })
}

/** Waits until the address bar shows this hash route (ignores the query part). */
export async function waitForHash(page, hash, timeout = 15_000) {
  await page.waitForFunction((wanted) => window.location.hash.split('?')[0] === wanted, hash, { timeout })
}

export async function signIn(page, email, password) {
  await go(page, '#/login')
  await page.fill('#login-email', email)
  await page.fill('#login-password', password)
  // The API allows 30 auth requests a minute per address, and every visitor here shares one
  // address. When the limit answers instead of the login, wait for the window and press again.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await page.click('form button[type="submit"]')
    await page.waitForSelector('button[title="خروج"], [role="alert"]', { timeout: 30_000 })
    const alert = page.locator('[role="alert"]')
    if ((await alert.count()) === 0) {
      // Signed in: the address bar must leave the guest-only login route (known defect fixed 2026-11-29).
      await page.waitForFunction(() => !window.location.hash.startsWith('#/login'), null, { timeout: 5000 })
      return
    }
    if (!(await alert.first().innerText()).includes('محاولات كتير')) return
    await page.waitForTimeout(8000)
  }
  throw new Error('login stayed rate limited')
}

/** Every account email "sent" so far (newest last): { to, template, link }. */
export async function mailbox() {
  const answer = await fetch(`http://127.0.0.1:${MAILBOX_PORT}/messages`)
  return answer.json()
}

/** The newest link of one kind sent to one address, as the `#/...` part the app routes on. */
export async function countMail(to, template) {
  return (await mailbox()).filter((message) => message.to === to && message.template === template).length
}

/**
 * `after` is the count taken before the action that sends the mail: a newer link replaces the
 * older one, so reading too early would return a link that is already dead.
 */
export async function lastLinkHash(to, template, after = 0) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const all = (await mailbox()).filter((message) => message.to === to && message.template === template)
    const found = all.length > after ? all.at(-1) : undefined
    if (found !== undefined) return new URL(found.link).hash
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`no ${template} email for ${to}`)
}

const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

/** The colours axe compared, so a contrast failure can be understood from the log alone. */
function contrastOf(node) {
  const data = node.any?.[0]?.data
  return data?.contrastRatio === undefined ? '' : ` [${data.fgColor} on ${data.bgColor}, ${data.contrastRatio}]`
}

/**
 * Runs axe-core in the page (WCAG 2.0/2.1/2.2 A and AA rules) and returns the serious and
 * critical violations as short lines. Injected through the debugger, so the page's CSP is untouched.
 */
export async function seriousA11yViolations(page) {
  // Sections fade in over 300ms (`settle` in depth.css): measured part-way, their text is half transparent.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ).then(() => undefined),
  )
  await page.evaluate(axeSource)
  const result = await page.evaluate(() =>
    window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }),
  )
  return result.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.map((node) => `${node.target.join(' ')}${contrastOf(node)}`).slice(0, 3).join(' | ')}`)
}
