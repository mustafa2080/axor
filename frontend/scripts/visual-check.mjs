// Browser check of the BUILT app (dist/), with the Content Security Policy sent as a real header and
// every /api/v1 call answered by a stub. No backend needed. See docs/adr/0030 and docs/adr/0055.
//
// Needs two things from outside the repo, both given by environment variables:
//   CHROMIUM_PATH     path to a Chromium/Chrome binary
//   PLAYWRIGHT_CORE   path to an installed `playwright-core` package directory
//   CHROMIUM_ARGS     optional, extra launch switches separated by spaces (some builds need their own)
//
// Usage (from frontend/, after `pnpm build`):
//   node scripts/visual-check.mjs shots <outDir> [--new]   screenshots (1440 and 390, light and dark)
//   node scripts/visual-check.mjs check [reportFile]       the full matrix, exits 1 on any problem
//   node scripts/visual-check.mjs perf [runs]               load numbers for the public pages (see `perf` below)
//   node scripts/visual-check.mjs responsive [reportFile]  phone, tablet and desktop sizes (see `responsive` below)
//   node scripts/visual-check.mjs mascot <outDir>           the four fallback stills of the guide robot, from the real 3D scene
//   node scripts/visual-check.mjs fps <path> [width] [s]    painted frames per second of a 3D page, second by second
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { buildCspHeader } from '../src/lib/csp.ts'
import { marketingUrlOfHash } from '../src/lib/site-routes.ts'
import { resolveStatic } from '../src/lib/static-routes.ts'
import { DASHBOARD_ROUTES, dashboardAnswer, dashboardShots } from './visual-dashboard-stubs.mjs'

const require = createRequire(import.meta.url)
const chromiumPath = process.env.CHROMIUM_PATH
const playwrightPath = process.env.PLAYWRIGHT_CORE
if (!chromiumPath || !playwrightPath) {
  console.error('Set CHROMIUM_PATH and PLAYWRIGHT_CORE (see the comment at the top of this file).')
  process.exit(2)
}
const { chromium } = require(playwrightPath)
const launchOptions = {
  executablePath: chromiumPath,
  args: ['--no-sandbox', ...(process.env.CHROMIUM_ARGS ?? '').split(' ').filter((arg) => arg !== '')],
}

// VISUAL_DIST points the check at another build (used by `perf` to compare with an older dist).
const dist = process.env.VISUAL_DIST ? path.resolve(process.env.VISUAL_DIST) + path.sep : fileURLToPath(new URL('../dist/', import.meta.url))
if (!existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/index.html is missing. Run `pnpm build` first.')
  process.exit(2)
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
}
const csp = buildCspHeader()

// The app is not served over a socket. Every request to this made-up origin is answered from dist/
// by request interception, with the policy as a real response header (so `frame-ancestors` and the
// header path are exercised too). Nothing touches the network or a local port.
const origin = 'https://axor.test'
/** Set by `perf` while it measures: one entry per file served. */
let tally = null
const PERF_LATENCY_MS = 40
// Which file answers which address is the same rule the e2e server and the nginx example follow
// (src/lib/static-routes.ts, ADR-0055): a page file per public path, a real 404 for anything unknown.
async function serveDist(route) {
  const url = new URL(route.request().url())
  let pathname
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    pathname = '/..'
  }
  const answer = resolveStatic(pathname, (name) => {
    const full = path.join(dist, name)
    return full.startsWith(dist) && existsSync(full) && statSync(full).isFile()
  })
  if (answer.kind === 'redirect') {
    await route.fulfill({ status: 301, headers: { location: answer.location + url.search } })
    return
  }
  // VISUAL_LEGACY=1: a build from before ADR-0055, where every unknown address fell back to index.html.
  const legacyFallback = process.env.VISUAL_LEGACY === '1' && answer.status === 404
  const file = path.join(dist, legacyFallback ? 'index.html' : answer.file)
  const body = readFileSync(file)
  if (tally !== null) {
    const kind = path.extname(file).slice(1)
    const compressible = ['html', 'js', 'css', 'svg', 'txt', 'xml'].includes(kind)
    tally.push({ name: file, kind, raw: body.length, wire: compressible ? gzipSync(body, { level: 5 }).length : body.length })
    // A fixed delay per request stands in for the round trip to a server (interception itself is instant).
    await new Promise((resolve) => setTimeout(resolve, PERF_LATENCY_MS))
  }
  await route.fulfill({
    status: legacyFallback ? 200 : answer.status,
    headers: {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-security-policy': csp,
      'x-content-type-options': 'nosniff',
    },
    body,
  })
}

// ---------------------------------------------------------------------------------------------
// Stub data. Shapes follow src/api/*.ts.
// ---------------------------------------------------------------------------------------------
const iso = (days) => new Date(Date.UTC(2026, 10, 29) + days * 86_400_000).toISOString()
const tenantUser = { id: 'u-tenant', email: 'owner@nile-freight.example', fullName: 'سلمى عبد الرحمن', kind: 'tenant', role: 'owner', tenantId: 't-1', emailVerified: false }
const platformUser = { id: 'u-platform', email: 'owner@axor.example', fullName: null, kind: 'platform', role: 'owner', tenantId: null, emailVerified: true }
const session = (user) => ({ accessToken: 'stub-token', accessTokenExpiresAt: iso(1), user })

const products = [
  { code: 'stark', name: 'STARK', status: 'available', activities: [{ code: 'shipping', name: 'شحن' }, { code: 'warehousing', name: 'مخازن' }] },
  { code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [] },
]
const spec = (priceMinor, users, api) => ({
  priceMinor,
  currency: 'EGP',
  billingPeriod: 'monthly',
  trialDays: 14,
  limits: { users, shipments_per_month: users === null ? null : users * 240 },
  features: { api_access: api, reports: true },
})
const publicPlans = [
  { code: 'basic', activity: null, version: 1, price: { amountMinor: 49_900, currency: 'EGP', billingPeriod: 'monthly' }, trialDays: 14, limits: { users: 5, shipments_per_month: 1200 }, features: { api_access: false, reports: true } },
  { code: 'pro', activity: 'shipping', version: 2, price: { amountMinor: 129_900, currency: 'EGP', billingPeriod: 'monthly' }, trialDays: 14, limits: { users: 25, shipments_per_month: 6000 }, features: { api_access: true, reports: true } },
]
const adminCatalog = [
  {
    id: 'p-1', code: 'stark', name: 'STARK', status: 'available',
    activities: [{ id: 'a-1', code: 'shipping', name: 'شحن', status: 'active' }, { id: 'a-2', code: 'warehousing', name: 'مخازن', status: 'active' }],
    plans: [
      { id: 'pl-1', code: 'basic', activityId: null, status: 'active', currentVersionId: 'v-1', versions: [{ id: 'v-1', version: 1, createdAt: iso(-40), ...spec(49_900, 5, false) }] },
      { id: 'pl-2', code: 'pro', activityId: 'a-1', status: 'active', currentVersionId: 'v-3', versions: [{ id: 'v-2', version: 1, createdAt: iso(-40), ...spec(119_900, 25, true) }, { id: 'v-3', version: 2, createdAt: iso(-9), ...spec(129_900, 25, true) }] },
    ],
  },
  { id: 'p-2', code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [], plans: [] },
]
// `renewal` mirrors backend/src/domain/renewal.ts (docs/api/dashboard.md): days are the server's number.
const renewal = (days, state, band) => ({ endsAt: days === null ? null : iso(days), daysRemaining: days, state, band })
const mySubscriptions = [
  { productCode: 'stark', productName: 'STARK', planCode: 'pro', status: 'trialing', entitled: true, trialEndsAt: iso(5), currentPeriodEnd: iso(5), canceledAt: null, version: { version: 2, pinned: false, ...spec(129_900, 25, true) }, renewal: renewal(5, 'trial', 'within_7') },
]
// SHOT_DATA=states: one subscription per renewal state, for the company home and profile stills.
const stateSubscriptions = [
  ['stark', 'STARK', 'pro', 'active', true, renewal(212, 'active', 'later')],
  ['caprina', 'CAPRINA', 'basic', 'active', true, renewal(0, 'active', 'within_7')],
  ['atlas', 'ATLAS', 'basic', 'past_due', true, renewal(-3, 'past_due', 'overdue')],
  ['orion', 'ORION', 'pro', 'expired', false, renewal(-11, 'expired', 'overdue')],
  ['vega', 'VEGA', 'basic', 'canceled', false, renewal(19, 'canceled', 'none')],
  ['lyra', 'LYRA', 'pro', 'active', true, renewal(null, 'no_end_date', 'none')],
].map(([productCode, productName, planCode, status, entitled, r]) => ({
  productCode, productName, planCode, status, entitled, trialEndsAt: null, currentPeriodEnd: r.endsAt, canceledAt: status === 'canceled' ? iso(-2) : null,
  version: { version: 1, pinned: false, ...spec(planCode === 'pro' ? 129_900 : 49_900, planCode === 'pro' ? 25 : 5, planCode === 'pro') }, renewal: r,
}))
const companyProfile = (subscriptions) => ({
  name: 'النيل للشحن', status: 'active', createdAt: iso(-5),
  contact: { email: 'info@nile-freight.example', phone: '+201001234567', city: 'القاهرة', address: '12 شارع النيل، المعادي', commercialRegistrationNo: null },
  seats: { used: 2, limit: 25 }, subscriptions,
})
const adminSubscriptions = [
  { id: 's-1', tenantId: 't-1', tenantName: 'النيل للشحن', productCode: 'stark', planCode: 'pro', status: 'trialing', entitled: true, trialEndsAt: iso(5), currentPeriodEnd: iso(5), canceledAt: null, createdAt: iso(-5), renewal: { endsAt: iso(5), daysRemaining: 5, state: 'trial', band: 'within_7' } },
  { id: 's-2', tenantId: 't-2', tenantName: 'دلتا للمخازن', productCode: 'stark', planCode: 'basic', status: 'active', entitled: true, trialEndsAt: null, currentPeriodEnd: iso(21), canceledAt: null, createdAt: iso(-61), renewal: { endsAt: iso(21), daysRemaining: 21, state: 'active', band: 'within_30' } },
  { id: 's-3', tenantId: 't-3', tenantName: 'سيناء للنقل', productCode: 'stark', planCode: 'basic', status: 'canceled', entitled: false, trialEndsAt: null, currentPeriodEnd: iso(-3), canceledAt: iso(-12), createdAt: iso(-93), renewal: { endsAt: iso(-3), daysRemaining: -3, state: 'canceled', band: 'none' } },
]
const tenants = [
  { id: 't-1', name: 'النيل للشحن', status: 'active', closedAt: null, createdAt: iso(-5), userCount: 4, subscriptionCount: 1, plans: [{ productCode: 'stark', productName: 'STARK', planCode: 'pro', status: 'trialing', entitled: true }], nearestRenewal: { subscriptionId: 's-1', productCode: 'stark', productName: 'STARK', planCode: 'pro', endsAt: iso(5), daysRemaining: 5, state: 'trial', band: 'within_7' } },
  { id: 't-2', name: 'دلتا للمخازن', status: 'active', closedAt: null, createdAt: iso(-61), userCount: 11, subscriptionCount: 1, plans: [{ productCode: 'stark', productName: 'STARK', planCode: 'basic', status: 'active', entitled: true }], nearestRenewal: { subscriptionId: 's-2', productCode: 'stark', productName: 'STARK', planCode: 'basic', endsAt: iso(21), daysRemaining: 21, state: 'active', band: 'within_30' } },
  { id: 't-3', name: 'سيناء للنقل', status: 'suspended', closedAt: null, createdAt: iso(-93), userCount: 2, subscriptionCount: 1, plans: [{ productCode: 'stark', productName: 'STARK', planCode: 'basic', status: 'canceled', entitled: false }], nearestRenewal: null },
]
const members = [
  { id: 'u-tenant', email: tenantUser.email, fullName: tenantUser.fullName, status: 'active', tenantRole: 'owner', emailVerifiedAt: null, createdAt: iso(-5) },
  { id: 'u-2', email: 'karim@nile-freight.example', fullName: 'كريم منصور', status: 'active', tenantRole: 'member', emailVerifiedAt: iso(-4), createdAt: iso(-4) },
]
const audit = [
  { id: 'l-1', createdAt: iso(-1), action: 'auth.login', actorUserId: 'u-platform', actorEmail: platformUser.email, tenantId: null, tenantName: null, targetType: null, targetId: null, targetLabel: null, metadata: null, requestId: 'req-7f3a' },
  { id: 'l-2', createdAt: iso(-2), action: 'tenant.suspended', actorUserId: 'u-platform', actorEmail: platformUser.email, tenantId: 't-3', tenantName: 'سيناء للنقل', targetType: 'tenant', targetId: 't-3', targetLabel: 'سيناء للنقل', metadata: { reason: 'طلب العميل' }, requestId: 'req-91bc' },
]
// Sample numbers agree across screens (3 companies, 3 subscriptions, 2 of 25 seats) so a reviewer
// reading the screenshots side by side does not take a stub mismatch for a product bug.
const overview = {
  tenants: { active: 2, suspended: 1, closed: 0, total: 3 },
  subscriptions: { trialing: 1, active: 1, past_due: 0, canceled: 1, expired: 0, total: 3 },
  trialsEndingSoon: 1,
  trialsEndingSoonDays: 7,
}
const emptyOverview = {
  tenants: { active: 0, suspended: 0, closed: 0, total: 0 },
  subscriptions: { trialing: 0, active: 0, past_due: 0, canceled: 0, expired: 0, total: 0 },
  trialsEndingSoon: 0,
  trialsEndingSoonDays: 7,
}
const pages = {
  faq: { title: 'الأسئلة الشائعة', items: [{ question: 'إزاي أبدأ تجربة؟', answer: ['سجّل شركتك واختار الباقة من صفحة الباقات.'] }, { question: 'مين يقدر يلغي الاشتراك؟', answer: ['مالك الشركة بس.'] }] },
  contact: { title: 'تواصل معنا', intro: 'ابعت لنا وهنرد عليك.', email: 'support@axor.example', details: [{ label: 'ساعات العمل', value: 'من الأحد للخميس' }] },
  terms: { title: 'الشروط والأحكام', updatedOn: '2026-11-20', sections: [{ heading: 'الاستخدام', paragraphs: ['نص تجريبي للفحص البصري فقط.'] }] },
  privacy: { title: 'سياسة الخصوصية', updatedOn: '2026-11-20', sections: [{ heading: 'البيانات', paragraphs: ['نص تجريبي للفحص البصري فقط.'] }] },
}
// SHOT_PAGES=bare (stills only): the site as it is before the owner writes anything: contact without an
// address or details, and the privacy page not published.
if (process.env.SHOT_PAGES === 'bare') {
  pages.contact = { title: 'تواصل معنا', intro: '', email: '', details: [] }
  pages.privacy = null
}
const sessions = [
  { id: 'se-1', createdAt: iso(-2), lastUsedAt: iso(0), userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0', current: true },
  { id: 'se-2', createdAt: iso(-9), lastUsedAt: iso(-3), userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) Safari/605.1', current: false },
]

// Null state (docs/review/2026-11-29-null-safety.md): every field the API contract allows to be null IS
// null, every optional list is empty, and plan terms carry no limits and no features. One record per
// status, so each branch of each screen renders with nothing to lean on.
const nullUser = (user) => ({ id: user.id, email: user.email, fullName: null, kind: user.kind, role: user.role, tenantId: user.tenantId })
const nullSpec = { priceMinor: 0, currency: 'EGP', billingPeriod: 'monthly', trialDays: 0, limits: { users: null, shipments_per_month: null, storage_gb: null }, features: {} }
const nullData = {
  products: [{ code: 'stark', name: 'STARK', status: 'available', activities: [] }, { code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [] }],
  publicPlans: [
    { code: 'basic', activity: null, version: 1, price: { amountMinor: 0, currency: 'EGP', billingPeriod: 'monthly' }, trialDays: 14, limits: { users: null, shipments_per_month: null, storage_gb: null }, features: {} },
    { code: 'custom_code', activity: null, version: 1, price: { amountMinor: 49_900, currency: 'EGP', billingPeriod: 'yearly' }, trialDays: 0, limits: {}, features: {} },
  ],
  adminCatalog: [
    {
      id: 'p-1', code: 'stark', name: 'STARK', status: 'available', activities: [],
      plans: [
        { id: 'pl-1', code: 'basic', activityId: null, status: 'active', currentVersionId: null, versions: [] },
        { id: 'pl-2', code: 'pro', activityId: null, status: 'archived', currentVersionId: 'v-9', versions: [{ id: 'v-9', version: 1, createdAt: iso(-40), ...nullSpec }] },
      ],
    },
    { id: 'p-2', code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [], plans: [] },
  ],
  mySubscriptions: ['trialing', 'active', 'past_due', 'canceled', 'expired'].map((status, index) => ({
    productCode: `sys${index}`, productName: `SYS${index}`, planCode: 'basic', status, entitled: index < 2,
    trialEndsAt: null, currentPeriodEnd: null, canceledAt: null, version: index % 2 === 0 ? null : { version: 1, pinned: false, ...nullSpec },
    renewal: { endsAt: null, daysRemaining: null, state: index < 2 ? 'no_end_date' : status, band: index < 2 || status === 'canceled' ? 'none' : 'overdue' },
  })),
  adminSubscriptions: ['trialing', 'active', 'past_due', 'canceled', 'expired'].map((status, index) => ({
    id: `s-${index}`, tenantId: `t-${index}`, tenantName: 'النيل للشحن', productCode: 'stark', planCode: 'basic', status, entitled: index < 2,
    trialEndsAt: null, currentPeriodEnd: null, canceledAt: null, createdAt: iso(-5),
  })),
  tenants: ['active', 'suspended', 'closed'].map((status, index) => ({ id: `t-${index}`, name: 'النيل للشحن', status, closedAt: null, createdAt: iso(-5), userCount: 0 })),
  members: [
    { id: 'u-tenant', email: tenantUser.email, fullName: null, status: 'active', tenantRole: 'owner', emailVerifiedAt: null, createdAt: iso(-5) },
    { id: 'u-2', email: 'karim@nile-freight.example', fullName: null, status: 'disabled', tenantRole: 'member', emailVerifiedAt: null, createdAt: iso(-4) },
  ],
  audit: ['auth.login', 'tenant.suspended', 'subscription.expired', 'some.future_action'].map((action, index) => ({
    id: `l-${index}`, createdAt: iso(-1), action, actorUserId: null, actorEmail: null, tenantId: null, tenantName: null, targetType: null, targetId: null, metadata: null, requestId: null,
  })),
  sessions: [
    { id: 'se-1', createdAt: iso(-2), lastUsedAt: iso(0), userAgent: null, current: true },
    { id: 'se-2', createdAt: iso(-9), lastUsedAt: iso(-3), userAgent: null, current: false },
  ],
}

const ok = (data, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) })
/** GET /admin/tenants carries `meta` (ADR-0054): one page here, so no next cursor. */
const okTenants = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data, meta: { limit: 20, offset: 0, sort: 'created', total: data.length, nextCursor: null } }) })
const fail = (status, code, details) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify({ error: { code, message: code, ...(details === undefined ? {} : { details }) } }),
})
const noContent = (status = 204) => ({ status, body: '' })

/**
 * scenario: { user: 'anon' | 'tenant' | 'platform', data: 'ok' | 'empty' | 'error' | 'loading', email: boolean }
 * `loading` never answers data calls, so the skeletons stay on screen.
 */
function answer(scenario, method, pathname) {
  const p = pathname.replace(/^\/api\/v1/, '')
  if (p === '/auth/refresh') {
    const pick = (user) => (scenario.data === 'nulls' ? nullUser(user) : user)
    if (scenario.user === 'tenant') return ok(session(pick(tenantUser)))
    if (scenario.user === 'platform') return ok(session(pick(platformUser)))
    return fail(401, 'UNAUTHORIZED')
  }
  if (p === '/auth/logout') return noContent()
  // New auth endpoints (contract in docs/adr/0031).
  if (p === '/auth/password-reset/request') return scenario.email ? { ...ok({ accepted: true }), status: 202 } : fail(404, 'NOT_FOUND')
  if (p === '/auth/password-reset/confirm' || p === '/auth/email-verification/confirm') {
    if (!scenario.email) return fail(404, 'NOT_FOUND')
    return scenario.data === 'error' ? fail(400, 'INVALID_OR_EXPIRED_TOKEN') : noContent()
  }
  if (p === '/auth/email-verification/request') return scenario.email ? noContent() : fail(404, 'NOT_FOUND')
  if (p === '/auth/sessions' && scenario.data === 'nulls') return ok(nullData.sessions)
  if (p === '/members/usage' && scenario.data === 'nulls') return ok({ seats: { used: 0, limit: null } })
  if (p === '/auth/sessions') return scenario.data === 'error' ? fail(500, 'INTERNAL') : ok(scenario.data === 'empty' ? [sessions[0]] : sessions)
  if (p === '/auth/sessions/revoke-others') return ok({ revoked: 1 })
  if (p === '/auth/change-password') return ok(session(scenario.user === 'platform' ? platformUser : tenantUser))
  if (p === '/members/usage') return scenario.data === 'error' ? fail(403, 'FORBIDDEN') : ok({ seats: { used: 2, limit: scenario.data === 'empty' ? null : 25 } })
  if (/^\/admin\/tenants\/[^/]+\/suspend$/.test(p)) return fail(400, 'INVALID_CURRENT_PASSWORD')

  if (scenario.data === 'loading') return null
  if (scenario.data === 'error') return fail(500, 'INTERNAL')
  const empty = scenario.data === 'empty'
  if (scenario.data === 'nulls') {
    if (p === '/site/home' || p === '/admin/site/home') return ok({ content: null, version: 0 })
    if (/^\/(?:admin\/)?site\/pages\/\w+$/.test(p)) return ok({ content: null, version: 0 })
    if (p === '/catalog/products') return ok(nullData.products)
    if (/^\/catalog\/products\/[^/]+\/plans$/.test(p)) return ok(nullData.publicPlans)
    if (p === '/subscriptions') return ok(nullData.mySubscriptions)
    if (p === '/company/profile') return ok({ name: 'النيل للشحن', status: 'active', createdAt: iso(-5), contact: { email: null, phone: null, city: null, address: null, commercialRegistrationNo: null }, seats: { used: 0, limit: null }, subscriptions: nullData.mySubscriptions })
    if (p === '/members') return ok(nullData.members)
    if (p === '/admin/overview') return ok(emptyOverview)
    if (p === '/admin/catalog') return ok(nullData.adminCatalog)
    if (p === '/admin/subscriptions') return ok(nullData.adminSubscriptions)
    if (p === '/admin/tenants') return okTenants(nullData.tenants)
    if (p === '/admin/audit-logs') return ok(nullData.audit)
    return fail(404, 'NOT_FOUND')
  }

  if (p === '/site/home' || p === '/admin/site/home') return ok({ content: null, version: 0 })
  const page = p.match(/^\/(?:admin\/)?site\/pages\/(\w+)$/)
  if (page) return ok({ content: empty ? null : (pages[page[1]] ?? null), version: empty ? 0 : 1 })
  if (p === '/catalog/products') return ok(empty ? [] : products)
  if (/^\/catalog\/products\/[^/]+\/plans$/.test(p)) return ok(empty ? [] : publicPlans)
  if (scenario.data === 'states' && p === '/subscriptions') return ok(stateSubscriptions)
  // SHOT_DATA=offers: a company with no subscription yet and the catalog available (the start-trial offers).
  if (scenario.data === 'offers' && p === '/subscriptions') return ok([])
  if (p === '/subscriptions') return ok(empty ? [] : mySubscriptions)
  // GET and PATCH answer the same profile (the PATCH stub does not apply the change).
  if (p === '/company/profile') return ok(companyProfile(scenario.data === 'states' ? stateSubscriptions : empty || scenario.data === 'offers' ? [] : mySubscriptions))
  if (p === '/members') return ok(empty ? [] : members)
  if (p === '/admin/overview') return ok(empty ? emptyOverview : overview)
  if (p === '/admin/catalog') return ok(empty ? [] : adminCatalog)
  if (p === '/admin/subscriptions') return ok(empty ? [] : adminSubscriptions)
  if (p === '/admin/tenants') return okTenants(empty ? [] : tenants)
  if (p === '/admin/audit-logs') return ok(empty ? [] : audit)
  return fail(404, 'NOT_FOUND')
}

const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="675"><rect width="900" height="675" fill="#8a94a6"/></svg>'

async function openPage(browser, { width, height = 900, theme, reduced, scenario }) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    colorScheme: theme,
    locale: 'ar-EG',
    timezoneId: 'Africa/Cairo',
  })
  const page = await context.newPage()
  page.__anon = scenario.user === 'anon'
  const log = { console: [], csp: [], unstubbed: [] }
  await page.addInitScript((value) => {
    try {
      localStorage.setItem('axor-theme', value)
    } catch {
      /* storage blocked */
    }
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__csp.push(`${event.violatedDirective} ${event.blockedURI}`)
    })
  }, theme)
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text()
    // A stubbed 4xx/5xx is logged by the browser as a failed resource; that is the scenario, not a bug.
    if (/Failed to load resource/.test(text) && /\/api\/v1\//.test(message.location().url ?? '')) return
    // The site's own 404 page arrives with a real 404 status (ADR-0055); the browser logs the document itself.
    if (/Failed to load resource/.test(text) && message.location().url === page.url() && /^\/(no-such-page|world\/x|systems\/[^/]+\/.*)$/.test(new URL(page.url()).pathname)) return
    log.console.push(text)
  })
  page.on('pageerror', (error) => log.console.push(`pageerror: ${error.message}`))
  await context.route(`${origin}/**`, serveDist)
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    // The control dashboard's routes are answered by its own stub module; everything else falls through.
    const reply = dashboardAnswer(scenario, request.method(), url) ?? answer(scenario, request.method(), url.pathname)
    if (reply === null) return // left pending on purpose
    await route.fulfill(reply)
  })
  // Home page photos come from an allowed remote host. Answer them locally: no network in the check.
  await page.route(/^https:\/\/images\.(unsplash|pexels)\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO }),
  )
  return { context, page, log }
}

/**
 * Routes are still named by their old hash form (`#/plans`), which keeps the ids and file names of
 * earlier runs. A visitor's public page is opened at its real path (`/plans`), a full page load of the
 * prerendered HTML followed by hydration; everything else lives in the application at `/app#/...`
 * (ADR-0055). `#/no-such-page` for a visitor is the application's 404; `/no-such-page` is the site's.
 */
async function go(page, hash) {
  const publicUrl = page.__anon === true ? (hash.startsWith('/') ? hash : marketingUrlOfHash(hash)) : null
  if (publicUrl !== null) {
    await page.goto(`${origin}${publicUrl}`, { waitUntil: 'load' })
  } else if (!page.url().startsWith(`${origin}/app#`)) {
    await page.goto(`${origin}/app${hash}`, { waitUntil: 'load' })
  } else {
    await page.evaluate((next) => {
      window.location.hash = next
    }, hash)
  }
  await page.waitForTimeout(700)
}

// ---------------------------------------------------------------------------------------------
// Route lists
// ---------------------------------------------------------------------------------------------
// The AXOR world pages (round 7), opened at their real paths. `/world/x` must be a real 404.
const WORLD_PATHS = ['/world', '/world/future', '/world/ai', '/world/business', '/world/business/logistics', '/world/business/owner', '/world/innovation', '/world/vision', '/world/x']
const PUBLIC_ROUTES = ['#/', '#/systems', '#/system?code=stark', '#/plans', '#/plans?view=cards', '#/trial', '#/faq', '#/contact', '#/terms', '#/privacy', '#/login', '#/register', '#/no-such-page', '/no-such-page', '/systems/not-built', ...WORLD_PATHS]
const NEW_ROUTES = ['#/forgot-password', '#/reset-password?token=stub-reset-token', '#/verify-email?token=stub-verify-token']
const COMPANY_ROUTES = ['#/', '#/start', '#/members', '#/profile']
// Extra routes for stills only.
const ADMIN_ROUTES = [...new Set(['#/overview', '#/products', '#/plans', '#/subscriptions', '#/tenants', '#/audit', '#/site', ...DASHBOARD_ROUTES])]
const slug = (hash) => (hash.replace(/^#?\//, '').replace(/[?=&]/g, '-').replace(/[^a-z0-9-]/gi, '') || 'home')

// ---------------------------------------------------------------------------------------------
// shots
// ---------------------------------------------------------------------------------------------
/**
 * Scroll the whole page in viewport steps, then return to the top. A real visitor scrolls; a full-page
 * capture does not, so lazy images would stay unloaded and scroll reveals would stay pending.
 */
async function scrollThrough(page) {
  await page.evaluate(async () => {
    const step = Math.max(200, window.innerHeight - 100)
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    window.scrollTo(0, document.documentElement.scrollHeight)
    await new Promise((resolve) => setTimeout(resolve, 400))
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(900)
}

async function shots(outDir, withNew) {
  mkdirSync(outDir, { recursive: true })
  const browser = await chromium.launch(launchOptions)
  const sets = [
    { name: 'public', scenario: { user: 'anon', data: 'ok', email: true }, routes: process.env.SHOT_ROUTES ? process.env.SHOT_ROUTES.split(',') : withNew ? [...PUBLIC_ROUTES, '#/plans?product=caprina', ...NEW_ROUTES] : ['#/', '#/plans', '#/login'] },
    { name: 'company', scenario: { user: 'tenant', data: process.env.SHOT_DATA ?? 'ok', email: true }, routes: ['#/', ...(withNew ? ['#/start', '#/members', '#/profile'] : [])] },
    { name: 'admin', scenario: { user: 'platform', data: process.env.SHOT_DATA ?? 'ok', email: true }, routes: ['#/overview', ...(withNew ? ['#/subscriptions', '#/audit', '#/plans', '#/products', '#/site', '#/site?page=faq'] : [])] },
  ].filter((set) => !process.env.SHOT_SETS || process.env.SHOT_SETS.split(',').includes(set.name))
  // SHOT_SETS=public limits the run to one area; SHOT_WIDTHS=1440,960,390 adds widths. SHOT_ROUTES=#/contact,#/faq replaces the public route list.
  const widths = process.env.SHOT_WIDTHS ? process.env.SHOT_WIDTHS.split(',').map(Number) : [1440, 390]
  for (const width of widths) {
    for (const theme of ['light', 'dark']) {
      for (const set of sets) {
        // Reduced motion for stills: entrance animations are skipped, so the shot is the resting state.
        const { context, page } = await openPage(browser, { width, theme, reduced: true, scenario: set.scenario })
        for (const hash of set.routes) {
          await go(page, hash)
          const file = path.join(outDir, `${set.name}-${slug(hash)}-${width}-${theme}.png`)
          await scrollThrough(page)
          await page.screenshot({ path: file, fullPage: true })
          console.log(file)
        }
        await context.close()
      }
    }
  }
  if (withNew && (!process.env.SHOT_SETS || process.env.SHOT_SETS.split(',').includes('interactive'))) await interactiveShots(browser, outDir)
  if (withNew && (!process.env.SHOT_SETS || process.env.SHOT_SETS.split(',').includes('dashboard'))) await dashboardShots({ browser, outDir, openPage, go, scrollThrough, widths })
  if (withNew && (!process.env.SHOT_SETS || process.env.SHOT_SETS.split(',').includes('dialogs'))) await dialogShots(browser, outDir)
  await browser.close()
}

/** Dialogs of the company and catalog screens (SHOT_SETS=dialogs): the long plan form, cancel, and disable member. */
async function dialogShots(browser, outDir) {
  const steps = [
    ['tenant', '#/', 'main button:has-text("إلغاء الاشتراك")', 'company-cancel-dialog'],
    ['tenant', '#/members', 'main button:has-text("تعطيل")', 'company-disable-dialog'],
    ['platform', '#/plans', 'main button:has-text("تعديل السعر والحدود")', 'admin-plan-version-dialog'],
    ['platform', '#/plans', 'main button:has-text("باقة جديدة")', 'admin-plan-new-dialog'],
    ['platform', '#/subscriptions', 'main button:has-text("تمديد")', 'admin-subscription-dialog'],
  ]
  for (const width of [1440, 390]) {
    for (const theme of ['light', 'dark']) {
      for (const [user, hash, selector, name] of steps) {
        const { context, page } = await openPage(browser, { width, theme, reduced: true, scenario: { user, data: 'ok', email: true } })
        await go(page, hash)
        // Under 720px the table is swapped for compact rows, so the first match can be the hidden table button.
        const button = page.locator(selector).locator('visible=true').first()
        if ((await button.count()) > 0) {
          await button.click()
          await page.waitForTimeout(500)
          const file = path.join(outDir, `${name}-${width}-${theme}.png`)
          await page.screenshot({ path: file })
          console.log(file)
          const wide = await page.evaluate(() => {
            const dialog = document.querySelector('dialog[open]')
            return dialog !== null && dialog.scrollWidth > dialog.clientWidth + 1
          })
          if (wide) console.log(`OVERFLOW in ${name} at ${width}`)
        } else {
          console.log(`skipped ${name}: no ${selector}`)
        }
        await context.close()
      }
    }
  }
}

/** States that need a click: mobile menu, tagline mid-scroll, security panel, members, companies and the suspend dialog. */
async function interactiveShots(browser, outDir) {
  const save = async (page, name) => {
    const file = path.join(outDir, `${name}.png`)
    await page.screenshot({ path: file })
    console.log(file)
  }
  for (const theme of ['light', 'dark']) {
    {
      const { context, page } = await openPage(browser, { width: 390, theme, reduced: false, scenario: { user: 'anon', data: 'ok', email: true } })
      await go(page, '#/')
      await page.click('[aria-controls="pub-menu"]')
      await page.waitForTimeout(1200)
      await save(page, `public-menu-open-390-${theme}`)
      await context.close()
    }
    {
      const { context, page } = await openPage(browser, { width: 1440, theme, reduced: false, scenario: { user: 'anon', data: 'ok', email: true } })
      await go(page, '#/')
      await save(page, `public-home-top-1440-${theme}`)
      await page.evaluate(() => document.querySelector('#home-start')?.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(900)
      await save(page, `public-home-closing-1440-${theme}`)
      // Motion on (no reduced-motion): the full page after a visitor scrolled through it.
      await scrollThrough(page)
      await page.screenshot({ path: path.join(outDir, `public-home-motion-1440-${theme}.png`), fullPage: true })
      await context.close()
    }
    {
      // Motion on and never scrolled: what a capture tool that does not scroll sees. Every section must
      // already be visible (ADR-0036); only lazy photos below the fold are still unloaded.
      const { context, page } = await openPage(browser, { width: 1440, theme, reduced: false, scenario: { user: 'anon', data: 'ok', email: true } })
      await go(page, '#/')
      await page.waitForTimeout(1200)
      await page.screenshot({ path: path.join(outDir, `public-home-noscroll-1440-${theme}.png`), fullPage: true })
      await context.close()
    }
    for (const width of [1440, 390]) {
      const { context, page } = await openPage(browser, { width, theme, reduced: true, scenario: { user: 'tenant', data: 'ok', email: true } })
      await go(page, '#/members')
      await save(page, `company-members-top-${width}-${theme}`)
      if (width === 390) {
        await page.click('.shell-bar .shell-menu')
        await page.waitForTimeout(500)
      }
      await page.click('button[title="حسابي"]')
      await page.waitForTimeout(900)
      await save(page, `company-security-panel-${width}-${theme}`)
      await context.close()
    }
    {
      const { context, page } = await openPage(browser, { width: 1440, theme, reduced: true, scenario: { user: 'platform', data: 'ok', email: true } })
      await go(page, '#/tenants')
      await save(page, `admin-tenants-1440-${theme}`)
      // Suspending is done from the company file now (not from the row).
      await page.click('main a:has-text("الملف")')
      const suspend = page.locator('main button:has-text("تعليق الشركة")')
      const found = await suspend.waitFor({ timeout: 8000 }).then(() => true, () => false)
      if (found) {
        await suspend.click()
        await page.fill('.modal input[type="text"]', 'مخالفة شروط الاستخدام')
        await page.fill('#suspend-password', 'wrong-password-example')
        await page.click('.modal button[type="submit"]')
        await page.waitForTimeout(700)
        await save(page, `admin-suspend-dialog-1440-${theme}`)
      } else {
        console.log('skipped admin-suspend-dialog: the company file did not load in this stub')
      }
      await context.close()
    }
  }
}

// ---------------------------------------------------------------------------------------------
// check
// ---------------------------------------------------------------------------------------------
/** Runs inside the page: layout facts that can be measured. */
function measure() {
  const root = document.documentElement
  const visible = (el) => {
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }
  const small = []
  for (const el of document.querySelectorAll('a[href], button, input, select, summary, [tabindex]:not([tabindex="-1"])')) {
    if (!visible(el) || el.closest('[aria-hidden="true"]')) continue
    // WCAG 2.5.8 exempts links inside a sentence.
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue
    let rect = el.getBoundingClientRect()
    // A checkbox or radio inside a label: the label is the target.
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) rect = el.closest('label').getBoundingClientRect()
    // A hit area extended with ::after (see .btn-small) counts.
    const after = getComputedStyle(el, '::after')
    // Only a negative inset grows the target; a drawn mark placed inside the element (FAQ plus sign) does not shrink it.
    const inset = parseFloat(after.top) || 0
    const grow = after.content !== 'none' && after.position === 'absolute' && inset < 0 ? -2 * inset : 0
    // Layout size, not the painted box: an entrance animation that is still scaling the element
    // must not make a 24px target read as 22px.
    const target = el.matches('input[type=checkbox], input[type=radio]') && el.closest('label') ? el.closest('label') : el
    const width = target.offsetWidth || rect.width
    const height = target.offsetHeight || rect.height
    if (width + grow < 24 || height + grow < 24) {
      small.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(width)}x${Math.round(height)}`)
    }
  }
  // Elements that stick out of the viewport and are not inside their own horizontal scroller.
  const wide = []
  if (root.scrollWidth > root.clientWidth) {
    for (const el of document.querySelectorAll('body *')) {
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || (rect.left >= -1 && rect.right <= root.clientWidth + 1)) continue
      let scroller = false
      for (let up = el.parentElement; up !== null && up !== document.body; up = up.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(up).overflowX)) scroller = true
      }
      if (!scroller) wide.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(rect.left)}..${Math.round(rect.right)}`)
    }
  }
  // Text a person can read or hear: the rendered text plus the attributes that are shown or announced.
  const WORDS = /(^|[^A-Za-z])(null|undefined|NaN|Invalid Date)(?![A-Za-z])/
  const words = []
  const seen = (text, where) => {
    const hit = WORDS.exec(text ?? '')
    if (hit !== null) words.push(`"${hit[2]}" in ${where}: ${String(text).slice(Math.max(0, hit.index - 30), hit.index + 40).replace(/\s+/g, ' ')}`)
  }
  seen(document.body.innerText, 'page text')
  seen(document.title, 'title')
  for (const el of document.querySelectorAll('[title], [aria-label], [placeholder], [alt], input, [href], [datetime]')) {
    for (const name of ['title', 'aria-label', 'placeholder', 'alt', 'href', 'datetime']) {
      if (el.hasAttribute(name)) seen(el.getAttribute(name), `${name} of ${el.tagName.toLowerCase()}`)
    }
    if ('value' in el && typeof el.value === 'string') seen(el.value, `value of ${el.tagName.toLowerCase()}`)
  }
  return {
    words: words.slice(0, 6),
    wide: wide.slice(0, 6),
    overflow: root.scrollWidth - root.clientWidth,
    small,
    csp: window.__csp ?? [],
    h1: document.querySelectorAll('h1').length,
    main: document.querySelectorAll('main').length,
    title: document.title,
  }
}

/** Tabs through the page and reports focused elements that show no focus indicator. */
async function focusProblems(page, limit = 14) {
  const problems = []
  await page.evaluate(() => {
    document.activeElement?.blur?.()
    window.scrollTo(0, 0)
  })
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(260)
    const result = await page.evaluate(() => {
      const el = document.activeElement
      if (el === null || el === document.body) return null
      const style = getComputedStyle(el)
      const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 && !/rgba?\(0, 0, 0, 0\)|transparent/.test(style.outlineColor)
      const ring = style.boxShadow !== 'none'
      return { name: `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`, shown: outline || ring }
    })
    if (result === null) break
    if (!result.shown) problems.push(result.name)
  }
  return [...new Set(problems)]
}

// `--only=<text>` keeps the page states whose id contains the text (for a quick re-check after a fix);
// `--only=a+b` needs every part (e.g. `/world+390+dark`).
const only = process.argv.find((item) => item.startsWith('--only='))?.slice('--only='.length)
const wanted = (id) => only === undefined || only.split('+').every((part) => id.includes(part))

async function check(reportFile) {
  const browser = await chromium.launch(launchOptions)
  const failures = []
  const rows = []
  const areas = [
    { name: 'public', scenario: { user: 'anon', data: 'ok', email: true }, routes: [...PUBLIC_ROUTES, ...NEW_ROUTES] },
    { name: 'company', scenario: { user: 'tenant', data: 'ok', email: true }, routes: COMPANY_ROUTES },
    { name: 'admin', scenario: { user: 'platform', data: 'ok', email: true }, routes: ADMIN_ROUTES },
  ]
  let loads = 0
  for (const width of [390, 768, 1024, 1440]) {
    for (const theme of ['light', 'dark']) {
      for (const reduced of [false, true]) {
        for (const area of areas) {
          if (!area.routes.some((hash) => wanted(`${area.name} ${hash} ${width} ${theme} ${reduced ? 'reduced' : 'motion'}`))) continue
          const { context, page, log } = await openPage(browser, { width, theme, reduced, scenario: area.scenario })
          for (const hash of area.routes) {
            if (!wanted(`${area.name} ${hash} ${width} ${theme} ${reduced ? 'reduced' : 'motion'}`)) continue
            await go(page, hash)
            loads += 1
            const facts = await page.evaluate(measure)
            // Focus is walked once per area/width/theme (motion does not change it).
            const focus = reduced ? [] : await focusProblems(page)
            const id = `${area.name} ${hash} ${width} ${theme} ${reduced ? 'reduced' : 'motion'}`
            const bad = []
            if (facts.overflow > 0) bad.push(`horizontal overflow ${facts.overflow}px (${facts.wide.join(', ')})`)
            if (facts.words.length > 0) bad.push(`missing value shown as text: ${facts.words.join(' | ')}`)
            if (facts.csp.length > 0) bad.push(`CSP: ${facts.csp.join(' | ')}`)
            if (facts.small.length > 0) bad.push(`targets under 24px: ${[...new Set(facts.small)].join(', ')}`)
            if (focus.length > 0) bad.push(`no focus indicator: ${focus.join(', ')}`)
            if (facts.main !== 1) bad.push(`<main> count ${facts.main}`)
            if (log.console.length > 0) bad.push(`console: ${log.console.splice(0).join(' | ')}`)
            rows.push({ id, ok: bad.length === 0, bad })
            if (bad.length > 0) failures.push(`${id}: ${bad.join('; ')}`)
          }
          await context.close()
        }
      }
    }
  }

  // Data states at 390 and 1440, light, motion on: empty, error, loading, and nulls (every nullable
  // field null; no "null", "undefined", "NaN" or "Invalid Date" may reach the screen, and nothing may throw).
  for (const data of ['empty', 'error', 'loading', 'nulls']) {
    for (const width of [390, 1440]) {
      for (const area of areas) {
        if (!area.routes.some((hash) => wanted(`${area.name} ${hash} ${width} light state=${data}`))) continue
        const { context, page, log } = await openPage(browser, { width, theme: 'light', reduced: false, scenario: { ...area.scenario, data } })
        for (const hash of area.routes) {
          const id = `${area.name} ${hash} ${width} light state=${data}`
          if (!wanted(id)) continue
          await go(page, hash)
          loads += 1
          const facts = await page.evaluate(measure)
          const bad = []
          if (facts.overflow > 0) bad.push(`horizontal overflow ${facts.overflow}px (${facts.wide.join(', ')})`)
          if (facts.words.length > 0) bad.push(`missing value shown as text: ${facts.words.join(' | ')}`)
          if (facts.csp.length > 0) bad.push(`CSP: ${facts.csp.join(' | ')}`)
          if (log.console.length > 0) bad.push(`console: ${log.console.splice(0).join(' | ')}`)
          rows.push({ id, ok: bad.length === 0, bad })
          if (bad.length > 0) failures.push(`${id}: ${bad.join('; ')}`)
        }
        await context.close()
      }
    }
  }

  // Null state, panels behind a click: the account/security panel (sessions with no device name,
  // a user with no name) for both kinds of user, and every dialog a row action opens.
  for (const area of areas.filter((item) => item.name !== 'public')) {
    const first = area.name === 'company' ? '#/members' : '#/tenants'
    const id = `${area.name} account panel and dialogs 1440 light state=nulls`
    if (!wanted(id)) continue
    const { context, page, log } = await openPage(browser, { width: 1440, theme: 'light', reduced: true, scenario: { ...area.scenario, data: 'nulls' } })
    await go(page, first)
    const bad = []
    const look = async (what) => {
      const facts = await page.evaluate(measure)
      if (facts.words.length > 0) bad.push(`${what}: ${facts.words.join(' | ')}`)
    }
    await page.click('button[title="حسابي"]')
    await page.waitForTimeout(900)
    await look('account panel')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    // Every row action button in the first table: open, read, close.
    const actions = await page.locator('main table tbody tr:first-child button').count()
    for (let index = 0; index < actions; index += 1) {
      await page.locator('main table tbody tr:first-child button').nth(index).click({ timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(400)
      await look(`row action ${index + 1}`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    }
    loads += 1
    if (log.console.length > 0) bad.push(`console: ${log.console.splice(0).join(' | ')}`)
    rows.push({ id, ok: bad.length === 0, bad })
    if (bad.length > 0) failures.push(`${id}: ${bad.join('; ')}`)
    await context.close()
  }
  await browser.close()

  const summary = `${rows.length} page states checked (${loads} loads), ${failures.length} with problems`
  console.log(summary)
  for (const line of failures) console.log(`FAIL ${line}`)
  if (reportFile !== undefined) {
    writeFileSync(reportFile, `${summary}\n\n${rows.map((row) => `${row.ok ? 'ok  ' : 'FAIL'} ${row.id}${row.ok ? '' : `\n     ${row.bad.join('\n     ')}`}`).join('\n')}\n`)
  }
  return failures.length === 0
}

/**
 * Load numbers for the public pages of the build in dist/ (or VISUAL_DIST): `perf [runs]`.
 * A lab measurement, not field data: Chromium headless, 390x844 viewport, CPU slowed 4x, files served
 * by interception with a fixed 40 ms per request and no bandwidth limit, API answered by the stubs.
 * For each page, the median of the runs: requests and bytes until the page is idle (gzip level 5 for
 * text, as the nginx example does), first contentful paint, largest contentful paint, cumulative
 * layout shift, and total blocking time (the part of every long task over 50 ms).
 *
 * PERF_DATA=1 first rewrites the public pages the way a production build with PRERENDER_API_ORIGIN
 * does (ADR-0055), reading the same stub data over a local port, so the HTML arrives with its
 * content; the data-free pages are put back afterwards.
 */
async function prerenderPages(apiOrigin) {
  const env = { ...process.env }
  if (apiOrigin === null) delete env.PRERENDER_API_ORIGIN
  else env.PRERENDER_API_ORIGIN = apiOrigin
  // Not spawnSync: the stub API lives in this process and has to answer while the script runs.
  const child = spawn(process.execPath, [fileURLToPath(new URL('./prerender.mjs', import.meta.url))], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk.toString()))
  child.stderr.on('data', (chunk) => (output += chunk.toString()))
  const code = await new Promise((resolve) => child.on('exit', resolve))
  if (code !== 0) throw new Error(`prerender failed:\n${output}`)
}

async function perf(runs) {
  const withData = process.env.PERF_DATA === '1'
  let stubApi = null
  if (withData) {
    stubApi = createServer((req, res) => {
      const reply = answer({ user: 'anon', data: 'ok', email: true }, req.method ?? 'GET', new URL(req.url ?? '/', 'http://stub').pathname)
      if (reply === null) res.writeHead(404).end()
      else res.writeHead(reply.status, { 'content-type': reply.contentType ?? 'application/json' }).end(reply.body ?? '')
    })
    await new Promise((resolve) => stubApi.listen(0, '127.0.0.1', resolve))
    await prerenderPages(`http://127.0.0.1:${stubApi.address().port}`)
  }
  try {
    await perfRuns(runs)
  } finally {
    if (stubApi !== null) {
      stubApi.close()
      await prerenderPages(null)
    }
  }
}

async function perfRuns(runs) {
  const browser = await chromium.launch(launchOptions)
  const legacy = process.env.VISUAL_LEGACY === '1'
  const targets = legacy ? [['home', '/'], ['plans', '/#/plans'], ['system', '/#/system?code=stark']] : [['home', '/'], ['plans', '/plans'], ['system', '/systems/stark'], ['world', '/world'], ['world-future', '/world/future'], ['overview', '/app#/overview', 'platform']]
        .filter(([, address]) => !address.startsWith('/world') || process.env.PERF_NO_WORLD !== '1')
        .filter(([name]) => process.env.PERF_ONLY === undefined || process.env.PERF_ONLY.split(',').includes(name))
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const out = {}
  for (const [name, address, user = 'anon'] of targets) {
    const samples = []
    for (let run = 0; run < runs; run += 1) {
      const { context, page, log } = await openPage(browser, { width: 390, theme: 'light', reduced: false, scenario: { user, data: 'ok', email: true } })
      const session = await context.newCDPSession(page)
      await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      await page.addInitScript(() => {
        window.__perf = { lcp: 0, cls: 0, tbt: 0 }
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__perf.lcp = entry.startTime
        }).observe({ type: 'largest-contentful-paint', buffered: true })
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__perf.cls += entry.value
        }).observe({ type: 'layout-shift', buffered: true })
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__perf.tbt += Math.max(0, entry.duration - 50)
        }).observe({ type: 'longtask', buffered: true })
      })
      let apiCalls = 0
      page.on('request', (request) => {
        if (request.url().includes('/api/v1/')) apiCalls += 1
      })
      tally = []
      await page.goto(`${origin}${address}`, { waitUntil: 'load' })
      await page.waitForSelector('main h1')
      await page.waitForTimeout(2500)
      const files = tally
      tally = null
      const facts = await page.evaluate(() => ({
        ...window.__perf,
        fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
        fonts: performance.getEntriesByType('resource').filter((entry) => entry.name.endsWith('.woff2')).length,
      }))
      const sum = (kind, field) => files.filter((file) => kind === null || file.kind === kind).reduce((total, file) => total + file[field], 0)
      samples.push({
        files: files.length,
        api: apiCalls,
        wireKb: sum(null, 'wire') / 1024,
        jsKb: sum('js', 'wire') / 1024,
        cssKb: sum('css', 'wire') / 1024,
        fontKb: sum('woff2', 'wire') / 1024,
        fonts: facts.fonts,
        fcp: facts.fcp,
        lcp: facts.lcp,
        cls: facts.cls,
        tbt: facts.tbt,
        // Files of the 3D code or the model among the downloads (must be 0 on a page without a scene).
        threeD: files.filter((file) => /\/(scenes|three)-[^/]*\.js$|\.glb$/.test(file.name ?? '')).length,
        errors: log.console.length,
      })
      await context.close()
    }
    out[name] = Object.fromEntries(Object.keys(samples[0]).map((key) => [key, Number(median(samples.map((sample) => sample[key])).toFixed(key === 'cls' ? 4 : 1))]))
    console.log(name, JSON.stringify(out[name]))
  }
  await browser.close()
}

/**
 * Quick stills while working: `one <outDir> <spec> [<spec> ...]`, spec = `user|hash|width[xheight]|theme|data|name[|click selector]`
 * (user: anon, tenant, platform or platform:<role>; data: ok, empty, error, loading, nulls, states, offers).
 * Prints a few layout facts for each page.
 */
async function one(outDir, specs) {
  mkdirSync(outDir, { recursive: true })
  const browser = await chromium.launch(launchOptions)
  for (const spec of specs) {
    const [who, hash, width, theme, data, name, click] = spec.split('|')
    const [user, role] = who.split(':')
    const [wide, high] = width.split('x').map(Number)
    const { context, page, log } = await openPage(browser, { width: wide, ...(high ? { height: high } : {}), theme, reduced: process.env.MOTION !== '1', scenario: { user, data: data || 'ok', email: true, ...(role ? { role } : {}) } })
    // KEEP_3D=1 (capture only, with MOTION=1): 3D scenes are fed a steady 25 fps clock, so the frame-rate guard never
    // freezes them to a still on this machine's software renderer and motion can be judged frame by frame.
    // KEEP_3D=gpu also hides the software renderer's name, so the scene draws with the full lighting a GPU gets.
    // This lives in the capture tool only: the site has no switch a visitor could use to defeat the guard.
    if (process.env.KEEP_3D) {
      await page.addInitScript((gpu) => {
        const real = window.requestAnimationFrame.bind(window)
        let last = -1
        let virtual = 0
        window.requestAnimationFrame = (callback) =>
          real((now) => {
            if (now !== last) {
              last = now
              virtual += 40
            }
            callback(virtual)
          })
        if (!gpu) return
        for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
          const original = proto.getParameter
          proto.getParameter = function (name) {
            return name === 0x9246 || name === 0x1f01 ? 'capture' : original.call(this, name)
          }
        }
      }, process.env.KEEP_3D === 'gpu')
    }
    await go(page, hash)
    // MOTION=1 opens the still with motion allowed; WAIT=<ms> waits before the capture (3D scenes load after first paint).
    if (process.env.WAIT) await page.waitForTimeout(Number(process.env.WAIT))
    // HIDE_GUIDE=1 closes the world guide first: it is fixed to the screen, and a full-page capture would draw it in the middle of the page.
    if (process.env.HIDE_GUIDE === '1' && (await page.locator('.world-guide-close').count()) > 0) {
      await page.locator('.world-guide-close').click()
      await page.waitForTimeout(300)
    }
    if (click) {
      await page.locator(click).locator('visible=true').first().click()
      await page.waitForTimeout(500)
    } else {
      await scrollThrough(page)
    }
    const file = path.join(outDir, `${name}.png`)
    await page.screenshot({ path: file, fullPage: !click })
    // FRAMES=<n> also saves n viewport captures 300 ms apart (`<name>-f01.png`…): a moving scene seen as a sequence.
    if (process.env.FRAMES) {
      await page.evaluate(() => window.scrollTo(0, 0))
      for (let frame = 1; frame <= Number(process.env.FRAMES); frame += 1) {
        await page.screenshot({ path: path.join(outDir, `${name}-f${String(frame).padStart(2, '0')}.png`) })
        await page.waitForTimeout(300)
      }
    }
    // PROBE='<js expression>' prints its value for each still (debugging a layout by its numbers).
    if (process.env.PROBE) console.log('probe', JSON.stringify(await page.evaluate(process.env.PROBE)))
    const facts = await page.evaluate(measure)
    console.log(file, JSON.stringify({ small: facts.small, overflow: facts.overflow, words: facts.words, console: log.console }))
    await context.close()
  }
  await browser.close()
}

// ---------------------------------------------------------------------------------------------
// responsive
// ---------------------------------------------------------------------------------------------
/** Runs in the page: what a narrow or short screen can break. */
function measureResponsive() {
  const root = document.documentElement
  // Shown to a person: not hidden by itself or by any ancestor (a closed menu keeps its items in the tree).
  const visible = (el) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }
  // The part of an element that is actually drawn: its box cut by every ancestor that clips or scrolls.
  const drawn = (el) => {
    const rect = el.getBoundingClientRect()
    const box = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    for (let up = el.parentElement; up !== null && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up)
      if (!/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) continue
      const clip = up.getBoundingClientRect()
      box.left = Math.max(box.left, clip.left)
      box.right = Math.min(box.right, clip.right)
      box.top = Math.max(box.top, clip.top)
      box.bottom = Math.min(box.bottom, clip.bottom)
    }
    return box
  }
  const name = (el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(' ')[0]}`
  const controls = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter(
    (el) => visible(el) && !el.closest('[aria-hidden="true"]') && !el.closest('[inert]') && !el.disabled && !el.closest('.sr-only, .skip-link'),
  )
  // Targets between 24 and 44 CSS px (allowed by WCAG 2.2 AA 2.5.8, below the 44 of 2.5.5 AAA).
  const under44 = []
  for (const el of controls) {
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue
    const target = el.matches('input[type=checkbox], input[type=radio]') && el.closest('label') ? el.closest('label') : el
    const after = getComputedStyle(el, '::after')
    const inset = parseFloat(after.top) || 0
    const grow = after.content !== 'none' && after.position === 'absolute' && inset < 0 ? -2 * inset : 0
    const width = (target.offsetWidth || target.getBoundingClientRect().width) + grow
    const height = (target.offsetHeight || target.getBoundingClientRect().height) + grow
    if (width < 44 || height < 44) under44.push(`${name(el)} smaller side ${Math.round(Math.min(width, height))}px`)
  }
  // Two controls drawn on top of each other (document coordinates; one inside the other does not count).
  const fixed = (el) => {
    for (let up = el; up !== null && up !== document.body; up = up.parentElement) if (/fixed|sticky/.test(getComputedStyle(up).position)) return true
    return false
  }
  const boxes = controls.filter((el) => !fixed(el)).map((el) => ({ el, rect: drawn(el) }))
  const overlaps = []
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]
      const b = boxes[j]
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left)
      const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top)
      if (w > 2 && h > 2) overlaps.push(`${name(a.el)} x ${name(b.el)} ${Math.round(w)}x${Math.round(h)}`)
    }
  }
  // Every control can be brought to a place where nothing covers its centre (sticky bars, the guide dock).
  const covered = []
  const before = window.scrollY
  for (const el of controls) {
    if (fixed(el)) continue
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const rect = el.getBoundingClientRect()
    const x = Math.min(root.clientWidth - 1, Math.max(0, rect.left + rect.width / 2))
    const y = Math.min(root.clientHeight - 1, Math.max(0, rect.top + rect.height / 2))
    const top = document.elementFromPoint(x, y)
    if (top === null || top === el || el.contains(top) || top.contains(el) || top.closest('label')?.contains(el)) continue
    // An image or decoration inside the same link/card is the control itself.
    if (top.closest('a[href], button') === el.closest('a[href], button') && el.closest('a[href], button') !== null) continue
    covered.push(`${name(el)} under ${name(top)}`)
  }
  window.scrollTo(0, before)
  // Text cut by its own box: the content is wider or taller than a box that hides overflow (ellipsis counts).
  const clipped = []
  for (const el of document.querySelectorAll('h1, h2, h3, h4, p, li, a, button, span, td, th, dt, dd, label, summary, figcaption')) {
    if (!visible(el) || el.closest('[aria-hidden="true"], .sr-only, .skip-link') || el.childElementCount > 0 || (el.textContent ?? '').trim() === '') continue
    const style = getComputedStyle(el)
    if (style.display === 'inline') continue
    const hides = /hidden|clip/.test(style.overflowX) || /hidden|clip/.test(style.overflowY)
    if (hides && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) clipped.push(`${name(el)} "${(el.textContent ?? '').trim().slice(0, 24)}"`)
    const rect = el.getBoundingClientRect()
    if (rect.right > root.clientWidth + 1 || rect.left < -1) {
      let scroller = false
      for (let up = el.parentElement; up !== null && up !== document.body; up = up.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(up).overflowX)) scroller = true
      if (!scroller) clipped.push(`${name(el)} outside the screen "${(el.textContent ?? '').trim().slice(0, 24)}"`)
    }
  }
  const scene = document.querySelector('.scene-3d')
  return {
    overflow: root.scrollWidth - root.clientWidth,
    under44: [...new Set(under44)],
    overlaps: [...new Set(overlaps)].slice(0, 8),
    covered: [...new Set(covered)].slice(0, 8),
    clipped: [...new Set(clipped)].slice(0, 8),
    scene: scene === null ? null : scene.dataset['3d'],
    controls: controls.length,
  }
}

const RESPONSIVE_VIEWPORTS = [
  [360, 740],
  [390, 844],
  [414, 896],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
  // phones on their side
  [800, 360],
  [844, 390],
  [896, 414],
]

/**
 * `responsive [reportFile]`: every public, world and auth page and the company and platform screens at eight
 * widths plus three phone-landscape sizes, both themes. Fails on horizontal scroll, a target under 24 px, a control
 * that another control or a fixed layer covers and that cannot be scrolled clear of it (the guide dock, open
 * and closed), text cut by its box, a console error or a policy violation. Targets under 44 px are
 * listed, not failed. Motion is reduced (a 3D scene draws one frame) except at 390x844 and 1440x900, where the
 * scenes run live. Chromium emulation only: not a real phone, not Safari, not Firefox.
 */
async function responsive(reportFile) {
  const browser = await chromium.launch(launchOptions)
  const failures = []
  const rows = []
  const under44 = new Map()
  const stacked = new Map()
  const scenes = new Map()
  const areas = [
    { name: 'public', scenario: { user: 'anon', data: 'ok', email: true }, routes: [...PUBLIC_ROUTES, ...NEW_ROUTES] },
    { name: 'company', scenario: { user: 'tenant', data: 'ok', email: true }, routes: COMPANY_ROUTES },
    { name: 'admin', scenario: { user: 'platform', data: 'ok', email: true }, routes: ADMIN_ROUTES },
  ]
  let loads = 0
  for (const [width, height] of RESPONSIVE_VIEWPORTS) {
    const live = (width === 390 && height === 844) || (width === 1440 && height === 900)
    for (const theme of ['dark', 'light']) {
      for (const area of areas) {
        const idOf = (hash, extra = '') => `${area.name} ${hash} ${width}x${height} ${theme}${extra}`
        if (!area.routes.some((hash) => wanted(idOf(hash)))) continue
        const { context, page, log } = await openPage(browser, { width, height, theme, reduced: !live, scenario: area.scenario })
        const judge = (id, facts) => {
          const bad = []
          if (facts.overflow > 0) bad.push(`horizontal scroll ${facts.overflow}px`)
          // Two controls that share space are a problem only when one of them cannot be reached (`covered`);
          // a row that is a link with a button drawn above it is a pattern, and is counted for the record.
          for (const item of facts.overlaps) stacked.set(item.replace(/ \d+x\d+$/, ''), (stacked.get(item.replace(/ \d+x\d+$/, '')) ?? 0) + 1)
          if (facts.covered.length > 0) bad.push(`control covered: ${facts.covered.join(', ')}`)
          if (facts.clipped.length > 0) bad.push(`text cut: ${facts.clipped.join(', ')}`)
          if (log.console.length > 0) bad.push(`console: ${log.console.splice(0).join(' | ')}`)
          for (const item of facts.under44) under44.set(item, (under44.get(item) ?? 0) + 1)
          rows.push({ id, ok: bad.length === 0, bad, under44: facts.under44.length })
          if (bad.length > 0) failures.push(`${id}: ${bad.join('; ')}`)
        }
        for (const hash of area.routes) {
          if (!wanted(idOf(hash))) continue
          await go(page, hash)
          if (live && hash.startsWith('/world') && hash !== '/world/x') await page.waitForTimeout(2500)
          loads += 1
          const base = await page.evaluate(measure)
          const facts = await page.evaluate(measureResponsive)
          if (base.small.length > 0) facts.clipped.push(...[...new Set(base.small)].map((item) => `target under 24px ${item}`))
          if (base.csp.length > 0) facts.clipped.push(`CSP ${base.csp.join(' | ')}`)
          if (facts.scene !== null) scenes.set(`${width}x${height} ${hash}`, facts.scene)
          judge(idOf(hash), facts)
          // The guide dock: open (the worlds open with it; the hub after «يلا نستكشف») and closed (the recall button).
          if (area.name === 'public' && hash.startsWith('/world') && hash !== '/world/x') {
            if (hash === '/world') {
              await page.locator('.world-welcome-start').click({ force: true })
              await page.waitForSelector('.world-guide[data-open="true"]')
              judge(idOf(hash, ' guide-open'), await page.evaluate(measureResponsive))
            }
            await page.locator('.world-guide-close').click()
            // In the hub the bubble is one voice: closing the tour brings the welcome back in the same place (no recall button);
            // in the other worlds the band gives way to the recall button.
            await page.waitForSelector(hash === '/world' ? '.world-welcome-start' : '.world-guide[data-open="false"]')
            judge(idOf(hash, ' guide-closed'), await page.evaluate(measureResponsive))
            // The next page must open with the guide again.
            await page.evaluate(() => sessionStorage.clear())
          }
        }
        await context.close()
      }
    }
  }
  await browser.close()
  const small = [...under44.entries()].sort((a, b) => b[1] - a[1])
  const lines = [
    `responsive: ${rows.length} page states (${loads} page loads) at ${RESPONSIVE_VIEWPORTS.map(([w, h]) => `${w}x${h}`).join(', ')}; dark and light`,
    `clean: ${rows.filter((row) => row.ok).length}; with problems: ${failures.length}`,
    '',
    ...failures,
    '',
    `targets under 44x44 CSS px (allowed at AA, listed for the record): ${small.length} kinds`,
    ...small.map(([item, count]) => `  ${item}  in ${count} states`),
    '',
    `controls that share space while both stay reachable (row link with a button above it): ${stacked.size} kinds`,
    ...[...stacked.entries()].map(([item, count]) => `  ${item}  in ${count} states`),
    '',
    '3D scene state per viewport (static = one still frame, live = running, off = still image):',
    ...[...scenes.entries()].map(([id, state]) => `  ${id}: ${state}`),
  ]
  if (reportFile !== undefined) writeFileSync(reportFile, lines.join('\n') + '\n')
  console.log(lines.slice(0, 2).join('\n'))
  for (const failure of failures.slice(0, 60)) console.log(failure)
  return failures.length === 0
}

/**
 * Frame rate of a 3D page from navigation on: `fps <path> [width] [seconds]`. Motion allowed. Prints, for each
 * second, the frames the browser painted and the scene's state (`data-3d`: loading, live, static = frozen by the
 * frame-rate guard). This machine renders WebGL in software, so the numbers are a floor, not what a GPU gives.
 */
async function fps(target, width, seconds) {
  const browser = await chromium.launch(launchOptions)
  const { context, page } = await openPage(browser, { width, theme: 'dark', reduced: false, scenario: { user: 'anon', data: 'ok', email: true } })
  await page.addInitScript(() => {
    const samples = []
    let frames = 0
    const tick = () => {
      frames += 1
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    setInterval(() => {
      const scene = document.querySelector('.scene-3d')
      samples.push(`${frames}:${scene === null ? 'none' : scene.dataset['3d']}`)
      frames = 0
    }, 1000)
    window.__fps = samples
  })
  await go(page, target)
  await page.waitForTimeout(seconds * 1000)
  console.log(target, width, (await page.evaluate(() => window.__fps)).join(' '))
  await context.close()
  await browser.close()
}

// ---------------------------------------------------------------------------------------------
// mascot
// ---------------------------------------------------------------------------------------------
/**
 * `mascot <outDir>`: renders the four still poses of the guide robot from the REAL 3D scene (the built site, the
 * shipped GLB), on a transparent background, as `mascot-<pose>.png` at 1440x960. These are the sources of the
 * fallback stills in `public/images/world/mascot-<pose>-{480,960}.webp` (docs/brand/README.md says how they are
 * converted). It opens the business world, whose four guide steps use the four poses in order, stretches the
 * guide's own robot stage over the whole viewport and hides everything else. Capture only: the page runs with the
 * policy bypassed so the capture stylesheet can be injected, and the renderer name is masked so the software cap
 * on canvas pixels does not apply to these stills.
 */
async function mascot(outDir) {
  mkdirSync(outDir, { recursive: true })
  const browser = await chromium.launch(launchOptions)
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, bypassCSP: true, reducedMotion: 'no-preference', locale: 'ar-EG', timezoneId: 'Africa/Cairo' })
  const page = await context.newPage()
  await page.addInitScript(() => {
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      const original = proto.getParameter
      proto.getParameter = function (name) {
        return name === 0x9246 || name === 0x1f01 ? 'still capture' : original.call(this, name)
      }
    }
    // A steady clock for the scene, so the frame-rate guard neither lowers the resolution nor freezes it mid-capture.
    const real = window.requestAnimationFrame.bind(window)
    let last = -1
    let virtual = 0
    window.requestAnimationFrame = (callback) =>
      real((now) => {
        if (now !== last) {
          last = now
          virtual += 40
        }
        callback(virtual)
      })
  })
  await context.route(`${origin}/**`, serveDist)
  await page.route('**/api/v1/**', async (route) => {
    const reply = answer({ user: 'anon', data: 'ok', email: true }, route.request().method(), new URL(route.request().url()).pathname)
    if (reply !== null) await route.fulfill(reply)
  })
  // Each pose is a guide step that has no page section to point at (so the guide plays the pose's own clip), except
  // `pointing`: every pointing step has a section, and there the guide raises its arm at it, which is the still it needs.
  const POSES = [
    ['welcome', '/world/ai', 0],
    ['pointing', '/world/business', 1],
    ['explaining', '/world/future', 3],
    ['thinking', '/world/business', 3],
  ]
  for (const [pose, where, step] of POSES) {
    await page.goto(`${origin}${where}`, { waitUntil: 'load' })
    await page.waitForSelector('.world-guide-robot[data-3d="live"]', { timeout: 120_000 })
    // The band shows the guide from the waist up; the stills are the whole robot.
    await page.evaluate(() => {
      document.querySelector('.world-guide-robot').dataset.framing = 'full'
    })
    await page.addStyleTag({
      content: `
        html, body { background: transparent !important; }
        body * { visibility: hidden !important; animation: none !important; }
        .world-guide-band { position: fixed !important; inset: 0 !important; z-index: 999 !important; display: block !important; padding: 0 !important; border: 0 !important; background: transparent !important; }
        .world-guide-robot { position: fixed !important; inset: 0 !important; inline-size: 1440px !important; block-size: 960px !important; aspect-ratio: auto !important; }
        .world-guide-robot, .world-guide-robot canvas { visibility: visible !important; }
      `,
    })
    for (let index = 0; index < step; index += 1) await page.evaluate(() => document.querySelector('.world-guide-controls .btn-primary')?.click())
    // Long enough for the clip of this step to blend in and reach its pose, short enough to beat the frame-rate guard.
    await page.waitForTimeout(Number(process.env.WAIT ?? 2600))
    const state = await page.evaluate(() => {
      const stage = document.querySelector('.world-guide-robot')
      const canvas = stage.querySelector('canvas')
      return `${stage.dataset['3d']} ${canvas.width}x${canvas.height} step ${document.querySelector('.world-guide').dataset.step}`
    })
    const file = path.join(outDir, `mascot-${pose}.png`)
    await page.screenshot({ path: file, omitBackground: true })
    console.log(file, state)
  }
  await context.close()
  await browser.close()
}

const [mode, arg, flag, ...rest] = process.argv.slice(2).filter((item) => !item.startsWith('--only='))
let passed = true
{
  if (mode === 'shots' && arg !== undefined) await shots(path.resolve(arg), flag === '--new')
  else if (mode === 'one' && arg !== undefined) await one(path.resolve(arg), [flag, ...rest].filter(Boolean))
  else if (mode === 'check') passed = await check(arg === undefined ? undefined : path.resolve(arg))
  else if (mode === 'perf') await perf(Number(arg ?? 5))
  else if (mode === 'responsive') passed = await responsive(arg === undefined ? undefined : path.resolve(arg))
  else if (mode === 'mascot' && arg !== undefined) await mascot(path.resolve(arg))
  else if (mode === 'fps' && arg !== undefined) await fps(arg, Number(flag ?? 1440), Number(rest[0] ?? 20))
  else {
    console.error('usage: visual-check.mjs shots <outDir> [--new] | check [reportFile] | perf [runs]')
    passed = false
  }
}
process.exit(passed ? 0 : 1)
