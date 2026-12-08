// Stub answers and screenshot steps for the platform control dashboard (overview, companies, company
// profile, renewals, calendar, forecast, platform users, settings, quick search). Used by visual-check.mjs.
// Shapes follow packages/contracts/src/index.ts and docs/api/dashboard.md. Every sample row reads as a
// sample («شركة عيّنة 1»); nothing here is a real company or a real figure.
import path from 'node:path'

const TODAY = '2026-12-01'
const at = (days, hour = 10) => new Date(Date.UTC(2026, 11, 1, hour) + days * 86_400_000).toISOString()
const day = (days) => at(days).slice(0, 10)
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const ok = (data, meta) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(meta === undefined ? { data } : { data, meta }) })
const fail = (status, code, message = code) => ({ status, contentType: 'application/json', body: JSON.stringify({ error: { code, message } }) })

const band = (days) => (days === null ? 'none' : days < 0 ? 'overdue' : days <= 7 ? 'within_7' : days <= 14 ? 'within_14' : days <= 30 ? 'within_30' : 'later')
const renewal = (days, state) => ({ endsAt: days === null ? null : at(days, 21), daysRemaining: days, state, band: band(days) })
const PRICES = { basic: 49_900, pro: 129_900, enterprise: 349_900 }
const price = (plan) => ({ priceMinor: PRICES[plan], currency: 'EGP', billingPeriod: 'monthly' })

// [company number, plan, status, renewal state, days remaining]
const RENEWAL_ROWS = [
  [7, 'pro', 'past_due', 'past_due', -6],
  [12, 'basic', 'past_due', 'past_due', -2],
  [3, 'pro', 'trialing', 'trial', 0],
  [1, 'pro', 'active', 'active', 2],
  [9, 'basic', 'trialing', 'trial', 3],
  [15, 'enterprise', 'active', 'active', 3],
  [4, 'basic', 'active', 'active', 6],
  [18, 'pro', 'active', 'active', 9],
  [2, 'basic', 'trialing', 'trial', 11],
  [21, 'pro', 'active', 'active', 13],
  [6, 'enterprise', 'active', 'active', 17],
  [10, 'basic', 'active', 'active', 17],
  [14, 'pro', 'active', 'active', 22],
  [5, 'basic', 'trialing', 'trial', 24],
  [11, 'pro', 'active', 'active', 28],
  [8, 'basic', 'active', 'active', 30],
]
const renewalItems = RENEWAL_ROWS.map(([n, plan, status, state, days], index) => ({
  subscriptionId: uuid(1000 + index),
  tenantId: uuid(n),
  tenantName: `شركة عيّنة ${n}`,
  tenantStatus: 'active',
  productCode: 'stark',
  productName: 'STARK',
  planCode: plan,
  status,
  entitled: status !== 'past_due',
  renewal: renewal(days, state),
  price: price(plan),
}))

const dashboard = {
  generatedAt: at(0, 8),
  timeZone: 'Africa/Cairo',
  today: TODAY,
  companies: { active: 38, suspended: 3, closed: 1, total: 42, newLast30Days: 6 },
  subscriptions: { trialing: 9, active: 27, past_due: 2, canceled: 4, expired: 5, total: 47 },
  renewals: { overdue: 2, within7: 5, within14: 8, within30: 14, overdueLookbackDays: 90 },
  trialsEnding: { within7: 2, within14: 3, within30: 4 },
  seatsInUse: 312,
}
const emptyDashboard = {
  ...dashboard,
  companies: { active: 0, suspended: 0, closed: 0, total: 0, newLast30Days: 0 },
  subscriptions: { trialing: 0, active: 0, past_due: 0, canceled: 0, expired: 0, total: 0 },
  renewals: { overdue: 0, within7: 0, within14: 0, within30: 0, overdueLookbackDays: 90 },
  trialsEnding: { within7: 0, within14: 0, within30: 0 },
  seatsInUse: 0,
}

const STATUSES = ['active', 'active', 'active', 'suspended', 'active', 'active', 'active', 'active', 'closed', 'active']
const companies = Array.from({ length: 42 }, (_, index) => ({
  id: uuid(index + 1),
  name: `شركة عيّنة ${index + 1}`,
  status: STATUSES[index % STATUSES.length],
  closedAt: STATUSES[index % STATUSES.length] === 'closed' ? at(-20) : null,
  createdAt: at(-(index * 9 + 3)),
  userCount: [4, 11, 2, 7, 25, 1, 9, 3, 0, 14][index % 10],
  // ADR-0054: plans and the nearest renewal, taken from the same sample renewals so the screens agree.
  ...(() => {
    const own = renewalItems.filter((item) => item.tenantId === uuid(index + 1))
    const first = own[0]
    return {
      subscriptionCount: own.length,
      plans: own.map((item) => ({ productCode: item.productCode, productName: item.productName, planCode: item.planCode, status: item.status, entitled: item.entitled })),
      nearestRenewal: first === undefined ? null : { ...first.renewal, subscriptionId: first.subscriptionId, productCode: first.productCode, productName: first.productName, planCode: first.planCode },
    }
  })(),
}))

function calendar(month, empty) {
  const [year, monthNumber] = month.split('-').map(Number)
  const length = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const days = Array.from({ length }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`
    const items = empty ? [] : renewalItems.filter((item) => item.renewal.daysRemaining >= 0 && day(item.renewal.daysRemaining) === date)
    // One busy day has more than the month answer carries: the day panel fetches the rest.
    const extra = !empty && date === '2026-12-18' ? 5 : 0
    return { date, count: items.length + extra, trials: items.filter((item) => item.renewal.state === 'trial').length, items: items.slice(0, 5) }
  })
  return { month, timeZone: 'Africa/Cairo', itemsPerDay: 5, total: days.reduce((sum, entry) => sum + entry.count, 0), days }
}

const group = (count, amountMinor, unpriced = 0) => ({ count, unpriced, amounts: count - unpriced > 0 ? [{ currency: 'EGP', count: count - unpriced, amountMinor }] : [] })
const forecast = {
  timeZone: 'Africa/Cairo',
  days: 30,
  from: TODAY,
  to: day(30),
  weeks: [
    { index: 1, from: day(0), to: day(6), trial: group(2, 179_800), paid: group(3, 529_700) },
    { index: 2, from: day(7), to: day(13), trial: group(1, 49_900), paid: group(2, 259_800) },
    { index: 3, from: day(14), to: day(20), trial: group(0, 0), paid: group(2, 399_800) },
    { index: 4, from: day(21), to: day(27), trial: group(1, 49_900), paid: group(2, 129_900, 1) },
    { index: 5, from: day(28), to: day(30), trial: group(0, 0), paid: group(1, 49_900) },
  ],
  // Same definition as dashboard.renewals.within30 (docs/api/dashboard.md): 4 trials + 10 paid = 14.
  totals: { trial: group(4, 279_600), paid: group(10, 1_369_100, 1) },
}
const emptyForecast = { ...forecast, weeks: forecast.weeks.map((week) => ({ ...week, trial: group(0, 0), paid: group(0, 0) })), totals: { trial: group(0, 0), paid: group(0, 0) } }

const terms = (plan, users) => ({ version: 2, pinned: false, priceMinor: PRICES[plan], currency: 'EGP', billingPeriod: 'monthly', trialDays: 14, limits: { users }, features: { reports: true } })
const profile = {
  id: uuid(1),
  name: 'شركة عيّنة 1',
  status: 'active',
  closedAt: null,
  createdAt: at(-212),
  contact: { email: 'accounts@sample-one.example', phone: '+201000000001', city: 'القاهرة', address: 'عنوان عيّنة، مدينة نصر', commercialRegistrationNo: '000001' },
  staffNote: 'ملاحظة عيّنة: العميل بيدفع تحويل بنكي أول كل شهر. جهة الاتصال للحسابات: مسؤول عيّنة.',
  members: { active: 21, invited: 2, disabled: 1, total: 24 },
  seats: { used: 23, limit: 25 },
  subscriptions: [
    { id: uuid(1003), createdAt: at(-212), productCode: 'stark', productName: 'STARK', planCode: 'pro', status: 'active', entitled: true, trialEndsAt: at(-198), currentPeriodEnd: at(2, 21), canceledAt: null, version: terms('pro', 25), renewal: renewal(2, 'active') },
    { id: uuid(1101), createdAt: at(-9), productCode: 'caprina', productName: 'CAPRINA', planCode: 'basic', status: 'trialing', entitled: true, trialEndsAt: at(5, 21), currentPeriodEnd: null, canceledAt: null, version: terms('basic', 5), renewal: renewal(5, 'trial') },
  ],
  lastMemberActivityAt: at(-1, 14),
  health: { level: 'at_risk', reasons: [{ code: 'renewal_within_7', severity: 'at_risk' }, { code: 'seats_nearly_full', severity: 'attention' }] },
}
// Every optional field null, no subscriptions, no members on record.
const nullProfile = {
  id: uuid(2),
  name: 'شركة عيّنة 2',
  status: 'active',
  closedAt: null,
  createdAt: at(-3),
  contact: { email: null, phone: null, city: null, address: null, commercialRegistrationNo: null },
  staffNote: null,
  members: { active: 0, invited: 0, disabled: 0, total: 0 },
  seats: { used: 0, limit: null },
  subscriptions: [
    { id: uuid(1201), createdAt: at(-3), productCode: 'stark', productName: 'STARK', planCode: 'custom_code', status: 'active', entitled: true, trialEndsAt: null, currentPeriodEnd: null, canceledAt: null, version: null, renewal: renewal(null, 'no_end_date') },
  ],
  lastMemberActivityAt: null,
  health: { level: 'good', reasons: [] },
}
const members = Array.from({ length: 8 }, (_, index) => ({
  id: uuid(2000 + index),
  email: `member${index + 1}@sample-one.example`,
  fullName: index === 5 ? null : `عضو عيّنة ${index + 1}`,
  role: index === 0 ? 'owner' : index === 1 ? 'admin' : 'member',
  status: index === 6 ? 'invited' : index === 7 ? 'disabled' : 'active',
  createdAt: at(-(200 - index * 20)),
  lastSeenAt: index >= 6 ? null : at(-index - 1, 9 + index),
}))
const events = [
  ['subscription.renewed', 'active', 'active', -28],
  ['subscription.activated', 'trialing', 'active', -198],
  ['subscription.trial_started', null, 'trialing', -212],
].map(([type, fromStatus, toStatus, days], index) => ({
  id: uuid(3000 + index),
  subscriptionId: uuid(1003),
  productCode: 'stark',
  type,
  fromStatus,
  toStatus,
  actorUserId: fromStatus === null ? null : 'u-platform',
  actorEmail: fromStatus === null ? null : 'owner@axor.example',
  createdAt: at(days, 12),
}))
const audit = [
  ['subscription.renewed', -28, { days: 30 }],
  ['tenant.profile_updated', -40, { fields: ['phone'] }],
  ['subscription.activated', -198, null],
].map(([action, days, metadata], index) => ({
  id: uuid(4000 + index),
  createdAt: at(days, 12),
  action,
  actorUserId: 'u-platform',
  actorEmail: 'owner@axor.example',
  tenantId: uuid(1),
  tenantName: 'شركة عيّنة 1',
  targetType: 'tenant',
  targetId: uuid(1),
  targetLabel: 'شركة عيّنة 1',
  metadata,
  requestId: `req-sample-${index}`,
}))

const staff = [
  { id: 'u-platform', email: 'owner@axor.example', fullName: null, role: 'owner', status: 'active', createdAt: at(-400), lastSeenAt: at(0, 7), mustChangePassword: false },
  { id: uuid(5001), email: 'admin.sample@axor.example', fullName: 'مدير عيّنة', role: 'admin', status: 'active', createdAt: at(-120), lastSeenAt: at(-2), mustChangePassword: false },
  { id: uuid(5002), email: 'support.sample@axor.example', fullName: 'دعم عيّنة', role: 'support', status: 'active', createdAt: at(-30), lastSeenAt: null, mustChangePassword: true },
  { id: uuid(5003), email: 'former.sample@axor.example', fullName: 'موظف سابق عيّنة', role: 'support', status: 'disabled', createdAt: at(-300), lastSeenAt: at(-90), mustChangePassword: false },
]
const SUPPORT = ['platform:tenants:read', 'platform:subscriptions:read', 'platform:users:read']
const ADMIN = [...SUPPORT, 'platform:tenants:manage', 'platform:plans:manage', 'platform:subscriptions:manage', 'platform:audit:read', 'platform:site:manage', 'platform:tenant-data:access']
const permissions = {
  tenant: { owner: ['tenant:members:manage'], admin: ['tenant:members:manage'], member: [] },
  platform: { owner: [...ADMIN, 'platform:users:manage'], admin: ADMIN, support: SUPPORT },
}
const settings = {
  environment: 'production',
  timeZone: 'Africa/Cairo',
  instances: 2,
  sharedState: 'database',
  accountEmail: { enabled: false, transport: 'log' },
  renewalReminders: { enabled: true, leadDays: [7, 1] },
  sessions: { accessTokenTtlSeconds: 900, refreshTokenTtlDays: 30 },
  trials: { source: 'plan_version' },
}
const search = {
  companies: [1, 10, 11].map((n) => ({ id: uuid(n), name: `شركة عيّنة ${n}`, status: 'active' })),
  users: [{ id: uuid(2000), email: 'member1@sample-one.example', fullName: 'عضو عيّنة 1', status: 'active', role: 'owner', tenantId: uuid(1), tenantName: 'شركة عيّنة 1' }],
}

/**
 * Answer for a dashboard API call, or undefined when the path is not one of ours (visual-check's own
 * `answer` then decides). scenario.role ('owner' default | 'admin' | 'support') sets the signed-in staff role
 * and the stub refuses what that role may not read, like the real API.
 */
export function dashboardAnswer(scenario, method, url) {
  const p = url.pathname.replace(/^\/api\/v1/, '')
  const role = scenario.role ?? 'owner'
  if (p === '/auth/refresh' && scenario.user === 'platform' && role !== 'owner') {
    return ok({ accessToken: 'stub-token', accessTokenExpiresAt: at(1), user: { id: `u-${role}`, email: `${role}.sample@axor.example`, fullName: role === 'admin' ? 'مدير عيّنة' : 'دعم عيّنة', kind: 'platform', role, tenantId: null, emailVerified: true, mustChangePassword: scenario.firstPassword === true } })
  }
  const mine =
    /^\/admin\/(dashboard|renewals|search|permissions|settings|platform-users|exports)(\/|$)/.test(p) ||
    /^\/admin\/tenants(\/[^/]+(\/(members|events))?)?$/.test(p) ||
    /^\/admin\/subscriptions\/[^/]+\/(renew|change-plan)$/.test(p) ||
    (p === '/admin/audit-logs' && url.searchParams.has('tenantId'))
  if (!mine) return undefined
  // Writes in the stills: the step-up dialogs show the wrong-password answer; the rest is refused plainly.
  if (method !== 'GET') return /platform-users/.test(p) ? fail(403, 'INVALID_CURRENT_PASSWORD') : fail(409, 'CONFLICT', 'This subscription was changed meanwhile, reload it and try again')
  if (scenario.data === 'loading') return null
  if (scenario.data === 'error') return fail(503, 'SERVICE_BUSY')
  const empty = scenario.data === 'empty'
  const nulls = scenario.data === 'nulls'
  if (role === 'support' && (/^\/admin\/(settings|exports|platform-users)/.test(p) || p === '/admin/audit-logs')) return fail(403, 'FORBIDDEN')
  if (role === 'admin' && /^\/admin\/platform-users/.test(p)) return fail(403, 'FORBIDDEN')

  if (p === '/admin/dashboard') return ok(empty || nulls ? emptyDashboard : dashboard)
  if (p === '/admin/renewals') {
    if (empty || nulls) return ok([], { limit: 50, nextCursor: null })
    const within = url.searchParams.get('within') ?? '30'
    const overdue = url.searchParams.get('includeOverdue') === 'true'
    const status = url.searchParams.get('status')
    const max = within === 'all' ? Infinity : Number(within)
    const items = renewalItems.filter((item) => (item.renewal.daysRemaining >= 0 ? item.renewal.daysRemaining <= max : overdue) && (status === null || item.status === status))
    return ok(items, { limit: 50, nextCursor: null })
  }
  if (p === '/admin/renewals/calendar') return ok(calendar(url.searchParams.get('month') ?? TODAY.slice(0, 7), empty || nulls))
  if (p === '/admin/renewals/calendar/day') {
    const date = url.searchParams.get('date') ?? TODAY
    const own = empty || nulls ? [] : renewalItems.filter((item) => item.renewal.daysRemaining >= 0 && day(item.renewal.daysRemaining) === date)
    // The busy day of the month answer (count = items + 5): the other five arrive here.
    const more = own.length === 0 || date !== '2026-12-18' ? [] : Array.from({ length: 5 }, (_, index) => ({ ...own[0], subscriptionId: uuid(1500 + index), tenantId: uuid(22 + index), tenantName: `شركة عيّنة ${22 + index}`, planCode: index % 2 === 0 ? 'basic' : 'pro', price: price(index % 2 === 0 ? 'basic' : 'pro') }))
    return ok({ date, timeZone: 'Africa/Cairo', limit: 200, items: [...own, ...more] })
  }
  if (p === '/admin/renewals/forecast') return ok(empty || nulls ? emptyForecast : forecast)
  if (p === '/admin/search') return ok(empty ? { companies: [], users: [] } : search)
  if (p === '/admin/permissions') return ok(permissions)
  if (p === '/admin/settings') return ok(settings)
  if (p === '/admin/platform-users') return ok(empty ? [staff[0]] : staff)
  if (p === '/admin/audit-logs') return ok(empty || nulls ? [] : audit, { nextCursor: null })
  if (p === '/admin/tenants') {
    const sort = url.searchParams.get('sort') === 'renewal' ? 'renewal' : 'created'
    const limit = Number(url.searchParams.get('limit') ?? 20)
    if (empty) return ok([], { limit, offset: 0, sort, total: 0, nextCursor: null })
    const q = url.searchParams.get('q')
    const status = url.searchParams.get('status')
    // The stub cursor is the next row number as text; the real one is opaque.
    const offset = Number(url.searchParams.get('cursor') ?? 0)
    const rank = (company) => (company.nearestRenewal === null ? Number.POSITIVE_INFINITY : company.nearestRenewal.daysRemaining)
    const matching = companies.filter((company) => (q === null || company.name.includes(q)) && (status === null || company.status === status))
    const ordered = sort === 'renewal' ? matching.toSorted((a, b) => rank(a) - rank(b)) : matching
    const next = offset + limit < ordered.length ? String(offset + limit) : null
    return ok(ordered.slice(offset, offset + limit), { limit, offset: 0, sort, total: ordered.length, nextCursor: next })
  }
  const sub = p.match(/^\/admin\/tenants\/([^/]+)(?:\/(members|events))?$/)
  if (sub !== null) {
    const bare = sub[1] === uuid(2) || nulls || empty
    if (sub[1] === uuid(404)) return fail(404, 'NOT_FOUND')
    if (sub[2] === 'members') return ok(bare ? [] : members, { limit: 20, nextCursor: bare ? null : 'stub-next' })
    if (sub[2] === 'events') return ok(bare ? [] : events, { limit: 20, nextCursor: null })
    return ok(bare ? nullProfile : profile)
  }
  if (/^\/admin\/exports\//.test(p)) return { status: 200, contentType: 'text/csv; charset=utf-8', headers: { 'x-export-total': '3', 'x-export-truncated': 'false' }, body: '\uFEFFid,name\n' }
  return undefined
}

/** Routes of the dashboard for the check matrix (overflow, CSP, missing values, focus) in every data state. */
export const DASHBOARD_ROUTES = ['#/overview', '#/tenants', `#/company?id=${uuid(1)}`, `#/company?id=${uuid(2)}`, '#/renewals', '#/calendar', '#/forecast', '#/staff', '#/settings']

/**
 * Stills of the dashboard: every screen at each width and theme, the data states, the read-only (support)
 * view, and the states that need a click (quick search, renew dialog, staff dialog, mobile menu).
 */
export async function dashboardShots({ browser, outDir, openPage, go, scrollThrough, widths }) {
  const full = async (page, name) => {
    await scrollThrough(page)
    const file = path.join(outDir, `${name}.png`)
    await page.screenshot({ path: file, fullPage: true })
    console.log(file)
  }
  const view = async (page, name) => {
    const file = path.join(outDir, `${name}.png`)
    await page.screenshot({ path: file })
    console.log(file)
  }
  const names = { '#/overview': 'overview', '#/tenants': 'companies', [`#/company?id=${uuid(1)}`]: 'company-profile', [`#/company?id=${uuid(2)}`]: 'company-profile-nulls', '#/renewals': 'renewals', '#/calendar': 'calendar', '#/forecast': 'forecast', '#/staff': 'staff', '#/settings': 'settings' }
  const platform = (extra = {}) => ({ user: 'platform', data: 'ok', email: true, ...extra })

  for (const width of widths) {
    for (const theme of ['light', 'dark']) {
      const { context, page } = await openPage(browser, { width, theme, reduced: true, scenario: platform() })
      for (const hash of DASHBOARD_ROUTES) {
        await go(page, hash)
        await full(page, `dash-${names[hash]}-${width}-${theme}`)
      }
      await go(page, '#/renewals?within=7')
      await full(page, `dash-renewals-7days-${width}-${theme}`)
      await context.close()
    }
  }

  // Data states, light: empty, error (server busy), loading.
  for (const data of ['empty', 'error', 'loading']) {
    for (const width of [1440, 390]) {
      const { context, page } = await openPage(browser, { width, theme: 'light', reduced: true, scenario: platform({ data }) })
      for (const hash of ['#/overview', '#/tenants', '#/renewals', '#/calendar', '#/forecast', `#/company?id=${uuid(1)}`]) {
        if (width === 390 && !['#/overview', '#/renewals'].includes(hash)) continue
        await go(page, hash)
        await full(page, `dash-${names[hash]}-${data}-${width}-light`)
      }
      await context.close()
    }
  }

  // Read-only role (support) and admin on the staff page.
  for (const width of [1440, 390]) {
    const { context, page } = await openPage(browser, { width, theme: 'light', reduced: true, scenario: platform({ role: 'support' }) })
    for (const hash of ['#/overview', '#/tenants', `#/company?id=${uuid(1)}`, '#/renewals', '#/staff', '#/settings']) {
      if (width === 390 && hash !== `#/company?id=${uuid(1)}`) continue
      await go(page, hash)
      await full(page, `dash-${names[hash]}-support-${width}-light`)
    }
    await context.close()
  }
  {
    const { context, page } = await openPage(browser, { width: 1440, theme: 'light', reduced: true, scenario: platform({ role: 'admin' }) })
    await go(page, '#/staff')
    await full(page, 'dash-staff-admin-1440-light')
    await context.close()
  }

  // First sign-in of a new staff account: only the change-password form opens (ADR-0048).
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      const { context, page } = await openPage(browser, { width, theme, reduced: true, scenario: platform({ role: 'support', firstPassword: true }) })
      await go(page, '#/overview')
      await full(page, `dash-first-password-${width}-${theme}`)
      await context.close()
    }
  }

  // States that need a click.
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      const { context, page } = await openPage(browser, { width, theme, reduced: true, scenario: platform() })
      await go(page, '#/overview')
      await page.keyboard.press('Control+k')
      await page.waitForTimeout(300)
      await view(page, `dash-command-pages-${width}-${theme}`)
      await page.keyboard.type('عيّنة')
      await page.waitForTimeout(900)
      await page.keyboard.press('ArrowDown')
      await view(page, `dash-command-results-${width}-${theme}`)
      await page.keyboard.press('Escape')

      await go(page, `#/company?id=${uuid(1)}`)
      await page.locator('main button:has-text("تجديد")').first().click()
      await page.waitForTimeout(400)
      await view(page, `dash-renew-dialog-${width}-${theme}`)
      await page.click('.modal button[type="submit"]')
      await page.waitForTimeout(600)
      await view(page, `dash-renew-dialog-refused-${width}-${theme}`)
      await page.keyboard.press('Escape')

      await page.locator('main button:has-text("تعديل بيانات التواصل")').first().click()
      await page.waitForTimeout(300)
      await page.locator('#contact-phone').scrollIntoViewIfNeeded()
      await view(page, `dash-contact-edit-${width}-${theme}`)

      await go(page, '#/staff')
      await page.locator('main button:has-text("مستخدم جديد")').click()
      await page.waitForTimeout(400)
      await view(page, `dash-staff-create-dialog-${width}-${theme}`)
      await page.keyboard.press('Escape')
      await page.locator('main button:has-text("تعطيل")').first().click()
      await page.fill('#staff-current-password', 'wrong-password-example')
      await page.click('.modal button[type="submit"]')
      await page.waitForTimeout(600)
      await view(page, `dash-staff-disable-dialog-${width}-${theme}`)
      await page.keyboard.press('Escape')

      await go(page, '#/calendar')
      await page.locator('[data-date="2026-12-18"] button').click()
      await page.waitForTimeout(300)
      await full(page, `dash-calendar-day-selected-${width}-${theme}`)

      if (width === 390) {
        await go(page, '#/overview')
        await page.click('.shell-bar .icon-btn')
        await page.waitForTimeout(500)
        await view(page, `dash-menu-open-${width}-${theme}`)
      }
      await context.close()
    }
  }
}
