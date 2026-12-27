import { describe, expect, it } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { CompanyProfile, CompanySubscription, Member } from '@axor/contracts'
import { AuditTable } from '../audit/AuditPage.tsx'
import type { AuditEntry } from '../api/audit.ts'
import type { Plan, Product } from '../api/catalog.ts'
import { PlanSection } from '../catalog/PlansPage.tsx'
import { ProductSection } from '../catalog/ProductsPage.tsx'
import { SubscriptionsTable } from '../subscriptions/SubscriptionsPage.tsx'
import type { AdminSubscription } from '../api/subscriptions.ts'
import { NearestCell, PlansCell } from '../tenants/TenantsPage.tsx'
import type { TenantRow } from '../api/tenants.ts'
import { MembersTable } from './MembersPage.tsx'
import { SeatUsage, SubscriptionSection } from './MySubscriptions.tsx'
import { SystemsList } from './SystemsCard.tsx'
import { openErrorMessage, postToSystem } from '../lib/linked-systems.ts'
import { ApiError } from '../api/client.ts'
import { ContactFacts, ContactForm, IdentityFacts, ProfileSubscriptions } from './ProfilePage.tsx'
import { RenewalCountdown, RenewalNote } from './Renewal.tsx'
import { profileFigure, renewalView } from '../lib/renewal-view.ts'

// Static markup (vitest runs in node). The live pages are covered by scripts/visual-check.mjs and the e2e journeys.
const html = (element: ReactElement) => renderToStaticMarkup(element)
const count = (text: string, part: string) => text.split(part).length - 1
const BAD = /NaN|null|undefined|Infinity|Invalid Date/
const clean = (text: string) => {
  expect(text).not.toMatch(BAD)
  expect(text).not.toMatch(/\sstyle=/)
}
const noop = () => {}

const trial: CompanySubscription = {
  productCode: 'stark',
  productName: 'STARK',
  planCode: 'pro',
  status: 'trialing',
  entitled: true,
  trialEndsAt: '2026-12-13T10:00:00.000Z',
  currentPeriodEnd: null,
  canceledAt: null,
  version: { version: 2, pinned: true, priceMinor: 149900, currency: 'EGP', billingPeriod: 'monthly', trialDays: 14, limits: { users: 10 }, features: { api_access: true, reports: false } },
  renewal: { endsAt: '2026-12-13T10:00:00.000Z', daysRemaining: 12, state: 'trial', band: 'within_14' },
}
/** Every optional field null, and the required `renewal` missing (an older server). */
const bare = {
  productCode: 'stark',
  productName: 'STARK',
  planCode: 'basic',
  status: 'active',
  entitled: false,
  trialEndsAt: null,
  currentPeriodEnd: null,
  canceledAt: null,
  version: null,
  renewal: null,
} as unknown as CompanySubscription

describe('RenewalCountdown', () => {
  it('shows the server days as the figure, the end date and the honest renewal sentence', () => {
    const out = html(<RenewalCountdown item={trial} />)
    expect(out).toContain('data-renewal-state="trial"')
    expect(out).toMatch(/>12</)
    expect(out).toContain('إدارة المنصة')
    expect(out).toContain('2026')
    clean(out)
  })

  it('renders one day and the last day in words that fit', () => {
    const one = html(<RenewalCountdown item={{ ...trial, renewal: { ...trial.renewal, daysRemaining: 1, band: 'within_7' } }} />)
    expect(one).toContain('يوم واحد')
    const today = html(<RenewalCountdown item={{ ...trial, renewal: { ...trial.renewal, daysRemaining: 0, band: 'within_7' } }} />)
    expect(today).toContain('النهارده')
    clean(one)
    clean(today)
  })

  it('covers expired, overdue, cancelled and no end date without a bad number', () => {
    const cases: [CompanySubscription['status'], CompanySubscription['renewal']][] = [
      ['expired', { endsAt: '2026-11-20T00:00:00.000Z', daysRemaining: -11, state: 'expired', band: 'overdue' }],
      ['past_due', { endsAt: '2026-11-29T00:00:00.000Z', daysRemaining: -2, state: 'past_due', band: 'overdue' }],
      ['canceled', { endsAt: '2026-12-20T00:00:00.000Z', daysRemaining: 19, state: 'canceled', band: 'none' }],
      ['active', { endsAt: null, daysRemaining: null, state: 'no_end_date', band: 'none' }],
    ]
    for (const [status, renewal] of cases) {
      const out = html(<RenewalCountdown item={{ ...trial, status, renewal }} />)
      expect(out).toContain(`data-renewal-state="${renewal.state}"`)
      expect(out).not.toMatch(/>-\d/)
      clean(out)
    }
    expect(html(<RenewalCountdown item={{ ...trial, status: 'active', renewal: { endsAt: null, daysRemaining: null, state: 'no_end_date', band: 'none' } }} />)).toContain(
      'من غير تاريخ انتهاء',
    )
  })

  it('survives a subscription with everything null and no renewal object', () => {
    const out = html(<RenewalCountdown item={bare} />)
    expect(out).toContain('class="renewal"')
    clean(out)
  })

  it('links the platform contact only when the site declares one', () => {
    const view = renewalView(trial)
    expect(html(<RenewalNote view={view} contactEmail={null} />)).not.toContain('<a')
    expect(html(<RenewalNote view={view} contactEmail="  " />)).not.toContain('<a')
    expect(html(<RenewalNote view={view} contactEmail="help@axor.example" />)).toContain('href="mailto:help@axor.example"')
  })
})

describe('SubscriptionSection (company home)', () => {
  it('names the system and plan, shows the countdown and the plan terms in words', () => {
    const out = html(<SubscriptionSection item={trial} onCancel={noop} />)
    expect(out).toContain('STARK')
    expect(out).toContain('الاحترافية')
    expect(out).toContain('تجربة')
    expect(out).toContain('الوصول مفتوح')
    expect(out).toContain('إلغاء الاشتراك')
    expect(out).toContain('1,499')
    clean(out)
  })

  it('has no cancel action for a member who cannot manage', () => {
    expect(html(<SubscriptionSection item={trial} />)).not.toContain('إلغاء الاشتراك')
  })

  it('renders a subscription with no version, no dates and no renewal', () => {
    const out = html(<SubscriptionSection item={bare} onCancel={noop} />)
    expect(out).toContain('STARK')
    expect(out).toContain('الوصول مقفول')
    clean(out)
  })
})

const fullProfile: CompanyProfile = {
  name: 'النيل للشحن السريع',
  status: 'active',
  createdAt: '2026-09-01T08:00:00.000Z',
  contact: { email: 'info@nile.example', phone: '+201001234567', city: 'القاهرة', address: '12 شارع النيل', commercialRegistrationNo: '12345' },
  seats: { used: 4, limit: 10 },
  subscriptions: [trial],
}
const nullProfile = {
  name: 'شركة من غير بيانات',
  status: 'active',
  createdAt: '2026-09-01T08:00:00.000Z',
  contact: { email: null, phone: null, city: null, address: null, commercialRegistrationNo: null },
  seats: { used: 1, limit: null },
  subscriptions: [bare],
} as CompanyProfile

describe('company profile parts', () => {
  it('IdentityFacts shows name, status, created date and seats', () => {
    const out = html(<IdentityFacts profile={fullProfile} />)
    expect(out).toContain('النيل للشحن السريع')
    expect(out).toContain('status-active')
    expect(out).toContain('2026')
    expect(out).toMatch(/4/)
    expect(out).toContain('10')
    clean(out)
  })

  it('IdentityFacts survives null, missing and wrong-typed values', () => {
    clean(html(<IdentityFacts profile={nullProfile} />))
    const broken = { name: null, status: null, createdAt: null, contact: null, seats: null, subscriptions: null } as unknown as CompanyProfile
    const out = html(<IdentityFacts profile={broken} />)
    expect(out).toContain('غير محدد')
    clean(out)
  })

  it('ContactFacts prints «غير محدد» for every empty field', () => {
    const out = html(<ContactFacts contact={nullProfile.contact} />)
    expect(count(out, 'غير محدد')).toBe(5)
    clean(out)
    clean(html(<ContactFacts contact={null} />))
    const full = html(<ContactFacts contact={fullProfile.contact} />)
    expect(full).toContain('info@nile.example')
    expect(full).not.toContain('غير محدد')
  })

  it('ContactForm has a labelled input per field, an error per field and one primary action', () => {
    const out = html(
      <ContactForm
        draft={{ email: 'info@nile.example', phone: '12', city: '', address: '', commercialRegistrationNo: '' }}
        errors={{ phone: 'اكتب رقم من 7 لـ 15 رقم، وممكن يبدأ بـ +.' }}
        busy={false}
        dirty
        error={null}
        saved={false}
        onChange={noop}
        onSubmit={noop}
        onReset={noop}
      />,
    )
    for (const name of ['email', 'phone', 'city', 'address', 'commercialRegistrationNo']) expect(out).toContain(`name="${name}"`)
    expect(out).toContain('value="info@nile.example"')
    expect(out).toContain('خطأ:')
    expect(count(out, 'btn-primary')).toBe(1)
    expect(out).toContain('حفظ بيانات التواصل')
    clean(out)
  })

  it('ContactForm disables saving when nothing changed or while busy, and reports a save', () => {
    const base = { draft: { email: '', phone: '', city: '', address: '', commercialRegistrationNo: '' }, errors: {}, error: null, onChange: noop, onSubmit: noop, onReset: noop }
    expect(html(<ContactForm {...base} busy={false} dirty={false} saved={false} />)).toMatch(/<button[^>]*type="submit"[^>]*disabled/)
    expect(html(<ContactForm {...base} busy dirty saved={false} />)).toMatch(/<button[^>]*type="submit"[^>]*disabled/)
    const saved = html(<ContactForm {...base} busy={false} dirty={false} saved />)
    expect(saved).toContain('تم حفظ بيانات التواصل.')
    expect(saved).toContain('role="status"')
  })

  it('ProfileSubscriptions lists plan and renewal, and gives one sentence and one action when empty', () => {
    const out = html(<ProfileSubscriptions items={[trial, bare]} />)
    expect(out).toContain('<table')
    expect(out).toContain('data-label')
    expect(out).toContain('STARK')
    clean(out)
    for (const items of [[], null, undefined]) {
      const empty = html(<ProfileSubscriptions items={items} />)
      expect(empty).not.toContain('<table')
      expect(count(empty, '<a ')).toBe(1)
    }
  })

  it('profileFigure is the nearest renewal, or nothing', () => {
    expect(profileFigure(fullProfile)).toEqual({ value: 12, unit: 'يوم', words: false, label: 'باقي على أقرب تجديد' })
    expect(profileFigure(nullProfile)).toBeUndefined()
    expect(profileFigure(null)).toBeUndefined()
    const late = { ...fullProfile, subscriptions: [{ ...trial, status: 'past_due' as const, renewal: { endsAt: '2026-11-29T00:00:00.000Z', daysRemaining: -2, state: 'past_due' as const, band: 'overdue' as const } }] }
    expect(profileFigure(late)).toEqual({ value: 'يومين', unit: undefined, words: true, label: 'متأخر على التجديد' })
  })
})

const member = (over: Partial<Member>): Member => ({
  id: 'm1',
  email: 'owner@nile.example',
  fullName: 'منى عادل',
  status: 'active',
  tenantRole: 'owner',
  emailVerifiedAt: '2026-09-01T08:00:00.000Z',
  createdAt: '2026-09-01T08:00:00.000Z',
  ...over,
})

describe('MembersTable', () => {
  const items = [
    member({}),
    member({ id: 'm2', email: 'staff@nile.example', fullName: null, tenantRole: 'member', emailVerifiedAt: null }),
    member({ id: 'm3', email: 'old@nile.example', fullName: 'سامي', tenantRole: 'read_only', status: 'disabled' }),
  ]
  const table = (role: string) => html(<MembersTable items={items} count={3} actor={{ id: 'm1', role }} busy={false} onRole={noop} onDisable={noop} onEnable={noop} onRenew={noop} onCancel={noop} />)

  it('is a stacking table with a caption, a status word per row and text actions', () => {
    const out = table('owner')
    expect(out).toContain('table-stack')
    expect(out).toContain('<caption')
    expect(out).toContain('data-label="العضو"')
    expect(count(out, 'class="status ')).toBeGreaterThanOrEqual(3)
    expect(out).toContain('btn-link')
    expect(out).not.toContain('badge')
    clean(out)
  })

  it('lets an owner change roles and disable others, never themselves', () => {
    const out = table('owner')
    expect(out).toContain('aria-label="دور staff@nile.example"')
    expect(out).not.toContain('aria-label="دور owner@nile.example"')
    expect(out).toContain('تعطيل')
    expect(out).toContain('تفعيل')
  })

  it('gives a member without permission no controls at all', () => {
    const out = table('member')
    expect(out).not.toContain('<select')
    expect(out).not.toContain('<button')
  })
})

describe('admin tables', () => {
  it('SubscriptionsTable shows company, plan, status and dates, with actions as text', () => {
    const rows: AdminSubscription[] = [
      { id: 's1', tenantId: 't1', tenantName: 'النيل', productCode: 'stark', planCode: 'pro', status: 'trialing', entitled: true, trialEndsAt: '2026-12-13T10:00:00.000Z', currentPeriodEnd: null, canceledAt: null, createdAt: '2026-11-29T10:00:00.000Z', renewal: { endsAt: '2026-12-13T10:00:00.000Z', daysRemaining: 12, state: 'trial', band: 'within_14' } },
      { id: 's2', tenantId: 't2', tenantName: null as unknown as string, productCode: 'stark', planCode: 'basic', status: 'expired', entitled: false, trialEndsAt: null, currentPeriodEnd: null, canceledAt: null, createdAt: null as unknown as string, renewal: { endsAt: null, daysRemaining: null, state: 'expired', band: 'none' } },
    ]
    const out = html(<SubscriptionsTable items={rows} count={2} onAction={noop} />)
    expect(out).toContain('table-swap')
    expect(out).toContain('class="rows"')
    expect(out).toContain('النيل')
    expect(out).toContain('غير محدد')
    expect(out).toContain('btn-link')
    clean(out)
  })

  it('SubscriptionsTable offers renew on running rows, activate only on ended ones, and shows days left', () => {
    const row = (id: string, status: AdminSubscription['status'], renewal: AdminSubscription['renewal']): AdminSubscription => ({ id, tenantId: 't1', tenantName: 'النيل', productCode: 'stark', planCode: 'pro', status, entitled: status === 'active' || status === 'trialing', trialEndsAt: null, currentPeriodEnd: renewal.endsAt, canceledAt: null, createdAt: '2026-11-01T10:00:00.000Z', renewal })
    const running = html(<SubscriptionsTable items={[row('a', 'active', { endsAt: '2026-12-04T10:00:00.000Z', daysRemaining: 3, state: 'active', band: 'within_7' }), row('b', 'trialing', { endsAt: '2026-12-13T10:00:00.000Z', daysRemaining: 12, state: 'trial', band: 'within_14' })]} onAction={noop} onRenew={noop} />)
    expect(running).toContain('باقي 3 أيام')
    expect(running).toContain('status-attention')
    expect(running).toContain('>تجديد<')
    expect(running).not.toContain('>تفعيل<')
    const ended = html(<SubscriptionsTable items={[row('c', 'past_due', { endsAt: '2026-11-29T10:00:00.000Z', daysRemaining: -2, state: 'past_due', band: 'overdue' }), row('d', 'expired', { endsAt: null, daysRemaining: null, state: 'expired', band: 'none' })]} onAction={noop} onRenew={noop} />)
    expect(ended).toContain('متأخر يومين')
    expect(ended).toContain('status-danger')
    expect(ended).toContain('>تفعيل<')
    expect(ended).not.toContain('>تجديد<')
    // A server that does not send `renewal` yet: a dash, not a crash.
    const old = html(<SubscriptionsTable items={[{ ...row('e', 'active', { endsAt: null, daysRemaining: null, state: 'active', band: 'none' }), renewal: undefined as unknown as AdminSubscription['renewal'] }]} onAction={noop} />)
    clean(running)
    clean(ended)
    clean(old)
  })

  it('companies list cells: plans and nearest renewal, null-safe', () => {
    const base: TenantRow = { id: 't1', name: 'النيل', status: 'active', closedAt: null, createdAt: '2026-11-01T10:00:00.000Z', userCount: 3 }
    const full: TenantRow = {
      ...base,
      subscriptionCount: 2,
      plans: [
        { productCode: 'caprina', productName: 'Caprina', planCode: 'basic', status: 'trialing', entitled: true },
        { productCode: 'stark', productName: 'Stark', planCode: 'pro', status: 'active', entitled: true },
      ],
      nearestRenewal: { subscriptionId: 's1', productCode: 'stark', productName: 'Stark', planCode: 'pro', endsAt: '2026-12-03T10:00:00.000Z', daysRemaining: -2, state: 'past_due', band: 'overdue' },
    }
    const plans = html(<PlansCell tenant={full} />)
    expect(plans).toContain('Caprina')
    expect(plans).toContain('Stark')
    const nearest = html(<NearestCell tenant={full} />)
    expect(nearest).toContain('متأخر يومين')
    expect(nearest).toContain('status-danger')
    expect(nearest).toContain('2026/12/03')
    expect(html(<PlansCell tenant={{ ...base, plans: [], nearestRenewal: null }} />)).toContain('من غير اشتراك')
    expect(html(<NearestCell tenant={{ ...base, plans: [], nearestRenewal: null }} />)).toContain('مفيش تجديد منتظر')
    // An older server without the new fields.
    for (const out of [plans, nearest, html(<PlansCell tenant={base} />), html(<NearestCell tenant={base} />), html(<NearestCell tenant={{ ...base, nearestRenewal: { ...full.nearestRenewal!, endsAt: null, daysRemaining: null } }} />)]) clean(out)
  })

  it('AuditTable marks only sensitive actions and survives null fields', () => {
    const entry = (over: Partial<AuditEntry>) =>
      ({
      id: 'a1',
      createdAt: '2026-11-29T10:00:00.000Z',
      action: 'auth.login',
      actorUserId: null,
      actorEmail: null,
      tenantId: null,
      tenantName: null,
      targetType: null,
      targetId: null,
      metadata: null,
      requestId: null,
      ...over,
    }) as AuditEntry
    const out = html(<AuditTable items={[entry({}), entry({ id: 'a2', action: 'auth.login_failed', actorEmail: 'admin@axor.example', tenantName: 'النيل', metadata: { reason: 'x' } })]} />)
    expect(out).toContain('<table')
    expect(count(out, 'status-attention')).toBe(1)
    expect(out).toContain('النيل')
    clean(out)
  })
})

describe('admin catalog sections', () => {
  const version = (n: number, priceMinor: number) => ({ id: `v${n}`, version: n, createdAt: '2026-11-0' + n + 'T10:00:00.000Z', priceMinor, currency: 'EGP', billingPeriod: 'monthly' as const, trialDays: 14, limits: { users: 5 * n }, features: { api_access: n > 1 } })
  const plan: Plan = { id: 'p1', code: 'pro', activityId: null, status: 'active', currentVersionId: 'v2', versions: [version(1, 99900), version(2, 149900)] }
  const product: Product = { id: 'pr1', code: 'stark', name: 'STARK', status: 'available', activities: [{ id: 'ac1', code: 'shipping', name: 'شحن', status: 'active' }], plans: [plan] }

  it('PlanSection shows the current price as the figure and the version history as a table', () => {
    const out = html(<PlanSection plan={plan} product={product} busy={false} onNewVersion={noop} onToggleStatus={noop} onRollback={noop} />)
    expect(out).toContain('الاحترافية')
    expect(out).toContain('1,499')
    expect(out).toContain('<table')
    expect(out).toContain('النسخة')
    expect(out).toContain('تعديل السعر والحدود')
    expect(out).not.toMatch(/[✓✗×]/)
    clean(out)
  })

  it('PlanSection survives a plan with no versions and no current version', () => {
    const out = html(<PlanSection plan={{ ...plan, currentVersionId: null, versions: [] }} product={{ ...product, activities: [] }} busy={false} onNewVersion={noop} onToggleStatus={noop} onRollback={noop} />)
    clean(out)
    clean(html(<PlanSection plan={{ ...plan, versions: null as unknown as [] }} product={{ ...product, activities: null as unknown as [] }} busy onNewVersion={noop} onToggleStatus={noop} onRollback={noop} />))
  })

  it('ProductSection lists activities in a table, or one sentence when there are none', () => {
    const out = html(<ProductSection product={product} onEdit={noop} onAddActivity={noop} onEditActivity={noop} />)
    expect(out).toContain('STARK')
    expect(out).toContain('شحن')
    expect(out).toContain('<table')
    clean(out)
    const empty = html(<ProductSection product={{ ...product, activities: [] }} onEdit={noop} onAddActivity={noop} onEditActivity={noop} />)
    expect(empty).not.toContain('<table')
    clean(empty)
  })
})

describe('SeatUsage (company home)', () => {
  it('shows used of limit with a bar, and the members link only for roles that can open it', () => {
    const out = html(<SeatUsage seats={{ used: 2, limit: 25 }} canSeeMembers />)
    expect(out).toContain('من <span class="numeral">25</span> مستخدمة')
    expect(out).toContain('الباقي <span class="numeral">23</span>')
    expect(out).toContain('class="seats-bar"')
    expect(out).toContain('width="8"')
    expect(out).toContain('href="#/members"')
    expect(html(<SeatUsage seats={{ used: 2, limit: 25 }} canSeeMembers={false} />)).not.toContain('#/members')
    clean(out)
  })

  it('draws no bar without a limit, says so when full, and renders nothing without numbers', () => {
    const open = html(<SeatUsage seats={{ used: 4, limit: null }} canSeeMembers={false} />)
    expect(open).toContain('من غير حد أقصى')
    expect(open).not.toContain('seats-bar')
    clean(open)
    const full = html(<SeatUsage seats={{ used: 30, limit: 25 }} canSeeMembers={false} />)
    expect(full).toContain('مفيش مقاعد فاضية')
    expect(full).toContain('seats-bar-full')
    expect(full).toContain('width="100"')
    clean(full)
    for (const seats of [null, undefined, {}, { used: Number.NaN, limit: 5 }, { used: 'x' }]) expect(html(<SeatUsage seats={seats as never} canSeeMembers />)).toBe('')
  })

  it('puts the cancel action in the foot of the plan block and passes the published contact email to the renewal note', () => {
    const out = html(<SubscriptionSection item={trial} onCancel={noop} contactEmail="help@company.example" />)
    expect(out).toContain('class="sub-terms-foot"')
    expect(out.indexOf('sub-terms-foot')).toBeGreaterThan(out.indexOf('class="facts'))
    expect(out).toContain('mailto:help@company.example')
    expect(html(<SubscriptionSection item={trial} onCancel={noop} />)).not.toContain('mailto:')
  })
})

describe('SystemsList (ADR-0063)', () => {
  const caprina = { code: 'caprina', name: 'CAPRINA', access: true, canOpen: true }

  it('shows the open button only when the user may open the system', () => {
    const owner = html(<SystemsList systems={[caprina]} opening={null} error={null} onOpen={noop} />)
    expect(owner).toContain('افتح النظام')
    expect(owner).toContain('الوصول مفتوح')
    clean(owner)
    const member = html(<SystemsList systems={[{ ...caprina, canOpen: false }]} opening={null} error={null} onOpen={noop} />)
    expect(member).not.toContain('افتح النظام')
    expect(member).toContain('لمالك الشركة ومديرها')
    const ended = html(<SystemsList systems={[{ ...caprina, access: false, canOpen: false }]} opening={null} error={null} onOpen={noop} />)
    expect(ended).toContain('الوصول مقفول')
    expect(ended).toContain('محفوظة')
  })

  it('renders nothing without systems, a dash for a missing name, and the error', () => {
    expect(html(<SystemsList systems={[]} opening={null} error={null} onOpen={noop} />)).toBe('')
    const odd = html(<SystemsList systems={[{ ...caprina, name: null as unknown as string }]} opening="caprina" error="خطأ" onOpen={noop} />)
    expect(odd).toContain('—')
    expect(odd).toContain('جاري الفتح')
    expect(odd).toContain('role="alert"')
    clean(odd)
  })

  it('explains 403 and 404 in Arabic', () => {
    expect(openErrorMessage(new ApiError(403, 'SYSTEM_ACCESS_DENIED', 'x'))).toContain('مش فعّال')
    expect(openErrorMessage(new ApiError(403, 'FORBIDDEN', 'x'))).toContain('لمالك الشركة ومديرها')
    expect(openErrorMessage(new ApiError(404, 'NOT_FOUND', 'x'))).toContain('مش مربوط')
  })

  it('posts the code in a hidden form and removes the form', () => {
    const events: string[] = []
    const element = (tag: string) => {
      const node: Record<string, unknown> = {
        tag,
        children: [] as unknown[],
        append: (child: unknown) => (node.children as unknown[]).push(child),
        submit: () => events.push(`submit ${String(node.method)} ${String(node.action)} ${JSON.stringify((node.children as Array<Record<string, unknown>>).map((c) => [c.type, c.name, c.value]))}`),
        remove: () => events.push('removed'),
      }
      return node
    }
    const doc = { createElement: element, body: { append: () => events.push('attached') } } as unknown as Document
    postToSystem('http://localhost:8000/api/axor/sign-in', 'secret-code', doc)
    expect(events).toEqual([
      'attached',
      'submit post http://localhost:8000/api/axor/sign-in [["hidden","code","secret-code"]]',
      'removed',
    ])
  })
})
