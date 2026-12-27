import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client.ts'
import {
  activityLabel,
  firstPasswordProblems,
  mustChangePassword,
  ADMIN_NAV,
  DEFAULT_RENEWAL_FILTERS,
  MISSING,
  WEEKDAYS,
  adminNavFor,
  bandStatus,
  calendarDayShort,
  calendarDayTitle,
  calendarGrid,
  can,
  canOpen,
  companyHref,
  companyIdOf,
  distribution,
  forecastAmounts,
  groupCount,
  healthReasons,
  healthStatus,
  monthOf,
  monthTitle,
  nearestRenewal,
  orMissing,
  parseRenewDays,
  parseRenewalFilters,
  permissionLabel,
  permissionRows,
  remainingWords,
  renewError,
  renewalStateLabel,
  renewalsHref,
  renewalsQuery,
  settingRows,
  shiftMonth,
  staffError,
  stripCounts,
  subscriptionKind,
  tenantKind,
  unpricedNote,
  weekdayColumn,
  windowLabel,
} from './dashboard.ts'

const BAD = /NaN|null|undefined|Infinity|Invalid Date/
const ID = '0b7e2d1c-3a4f-4c5d-8e9f-a1b2c3d4e5f6'

describe('permission-based navigation', () => {
  it('shows the owner every page, in control-panel order', () => {
    expect(adminNavFor('owner').map((entry) => entry.route)).toEqual([
      'overview',
      'tickets',
      'renewals',
      'calendar',
      'forecast',
      'tenants',
      'subscriptions',
      'products',
      'plans',
      'announcements',
      'site',
      'audit',
      'staff',
      'settings',
    ])
    expect(adminNavFor('owner')).toEqual([...ADMIN_NAV])
    // Three labelled groups, each a contiguous run.
    expect(adminNavFor('owner').map((entry) => entry.group)).toEqual([...Array<string>(5).fill('متابعة'), ...Array<string>(6).fill('الكتالوج'), ...Array<string>(3).fill('الإدارة')])
  })

  it('shows the admin the same pages (staff page carries the permission matrix)', () => {
    expect(adminNavFor('admin').map((entry) => entry.route)).toEqual(adminNavFor('owner').map((entry) => entry.route))
  })

  it('hides catalog, site, notices, audit and settings from support', () => {
    expect(adminNavFor('support').map((entry) => entry.route)).toEqual(['overview', 'tickets', 'renewals', 'calendar', 'forecast', 'tenants', 'subscriptions', 'staff'])
  })

  it('gives nothing to an unknown or missing role', () => {
    for (const role of ['member', '', null, undefined, 7]) {
      expect(adminNavFor(role)).toEqual([])
      expect(canOpen(role, 'overview')).toBe(false)
      expect(can(role, 'tenants:read')).toBe(false)
    }
  })

  it('gates routes and capabilities by role', () => {
    expect(canOpen('support', 'company')).toBe(true)
    expect(canOpen('support', 'settings')).toBe(false)
    expect(canOpen('support', 'audit')).toBe(false)
    expect(canOpen('support', 'products')).toBe(false)
    expect(canOpen('admin', 'settings')).toBe(true)
    expect(can('support', 'tenants:manage')).toBe(false)
    expect(can('support', 'subscriptions:manage')).toBe(false)
    expect(can('support', 'export')).toBe(false)
    expect(can('support', 'audit:read')).toBe(false)
    expect(can('admin', 'export')).toBe(true)
    expect(can('admin', 'staff:manage')).toBe(false)
    expect(can('owner', 'staff:manage')).toBe(true)
  })

  it('gives every nav entry a distinct hash and a label', () => {
    expect(new Set(ADMIN_NAV.map((entry) => entry.href)).size).toBe(ADMIN_NAV.length)
    for (const entry of ADMIN_NAV) expect(entry.label.length).toBeGreaterThan(2)
  })
})

describe('company links', () => {
  it('round-trips the company id through the hash', () => {
    expect(companyHref(ID)).toBe(`#/company?id=${ID}`)
    expect(companyIdOf(companyHref(ID))).toBe(ID)
    expect(companyIdOf(`#/company?id=${ID.toUpperCase()}`)).toBe(ID)
  })

  it('rejects a missing or malformed id instead of asking the server', () => {
    for (const hash of ['#/company', '#/company?id=', '#/company?id=1', '#/company?id=../x', '#/company?name=x']) expect(companyIdOf(hash), hash).toBeNull()
  })
})

describe('renewal filters', () => {
  it('defaults to 30 days including overdue', () => {
    expect(parseRenewalFilters('#/renewals')).toEqual(DEFAULT_RENEWAL_FILTERS)
    expect(renewalsHref()).toBe('#/renewals')
    expect(renewalsHref(DEFAULT_RENEWAL_FILTERS)).toBe('#/renewals')
  })

  it('round-trips every filter through the page link', () => {
    const filters = { search: 'النيل', within: 7 as const, includeOverdue: false, productCode: 'stark', status: 'trialing' as const }
    expect(renewalsHref(filters)).toBe(`#/renewals?q=${encodeURIComponent('النيل')}&within=7&overdue=0&product=stark&status=trialing`)
    expect(parseRenewalFilters(renewalsHref(filters))).toEqual(filters)
    expect(parseRenewalFilters(renewalsHref({ within: 'all' })).within).toBe('all')
    expect(parseRenewalFilters(renewalsHref({ within: 14 })).within).toBe(14)
  })

  it('falls back to the default for unknown values', () => {
    expect(parseRenewalFilters('#/renewals?within=90&overdue=maybe&product=BAD CODE&status=canceled')).toEqual(DEFAULT_RENEWAL_FILTERS)
  })

  it('builds the API query with explicit includeOverdue (the server default is false)', () => {
    expect(renewalsQuery(DEFAULT_RENEWAL_FILTERS).toString()).toBe('within=30&includeOverdue=true')
    expect(renewalsQuery({ search: 'النيل', within: 'all', includeOverdue: false, productCode: 'stark', status: 'active' }).toString()).toBe(
      `within=all&includeOverdue=false&q=${encodeURIComponent('النيل')}&productCode=stark&status=active`,
    )
  })

  it('labels the windows', () => {
    expect([7, 14, 30, 'all'].map((window) => windowLabel(window as 7 | 14 | 30 | 'all'))).toEqual(['7 أيام', '14 يوم', '30 يوم', 'الكل'])
  })
})

describe('renewal wording (server numbers only)', () => {
  it('words the days remaining', () => {
    expect(remainingWords({ daysRemaining: 9, state: 'active' })).toBe('باقي 9 أيام')
    expect(remainingWords({ daysRemaining: 0, state: 'trial' })).toBe('ينتهي اليوم')
    expect(remainingWords({ daysRemaining: -3, state: 'past_due' })).toContain('متأخر')
    expect(remainingWords({ daysRemaining: -3, state: 'expired' })).toContain('انتهى من')
    expect(remainingWords({ daysRemaining: 5, state: 'canceled' })).toBe('ملغي')
  })

  it('never prints a missing number', () => {
    expect(remainingWords({ daysRemaining: null, state: 'no_end_date' })).toBe('من غير تاريخ انتهاء')
    expect(remainingWords(null)).toBe(MISSING)
    expect(remainingWords(undefined)).toBe(MISSING)
    expect(remainingWords({ daysRemaining: Number.NaN, state: 'active' })).not.toMatch(BAD)
  })

  it('maps bands to a marker and a word; within 7 is the accent, overdue is danger', () => {
    expect(bandStatus('overdue')).toEqual({ kind: 'danger', word: 'متأخر' })
    expect(bandStatus('within_7').kind).toBe('attention')
    expect(bandStatus('within_14').kind).toBe('active')
    expect(bandStatus('later').kind).toBe('active')
    expect(bandStatus('some_new_band')).toEqual({ kind: 'ended', word: MISSING })
    expect(bandStatus(null).word).toBe(MISSING)
  })

  it('labels states and survives unknown ones', () => {
    expect(renewalStateLabel('trial')).toBe('تجربة')
    expect(renewalStateLabel('active')).toBe('مدفوع')
    expect(renewalStateLabel('constructor')).toBe(MISSING)
    expect(subscriptionKind('past_due')).toBe('danger')
    expect(subscriptionKind('toString')).toBe('ended')
    expect(tenantKind('suspended')).toBe('danger')
    expect(tenantKind(undefined)).toBe('ended')
  })

  it('picks the nearest renewal by the server number, skipping canceled and undated', () => {
    const sub = (id: string, daysRemaining: number | null, state: string) => ({ id, renewal: { endsAt: null, daysRemaining, state, band: 'none' } }) as never
    expect(nearestRenewal([sub('a', 20, 'active'), sub('b', 4, 'trial'), sub('c', 1, 'canceled'), sub('d', null, 'no_end_date')])).toMatchObject({ id: 'b' })
    expect(nearestRenewal([sub('a', -2, 'past_due'), sub('b', 4, 'trial')])).toMatchObject({ id: 'a' })
    expect(nearestRenewal([sub('c', 1, 'canceled')])).toBeNull()
    expect(nearestRenewal([])).toBeNull()
    expect(nearestRenewal(null)).toBeNull()
  })
})

describe('health', () => {
  it('is a word, never a score', () => {
    expect(healthStatus('good').word).toBe('سليمة')
    expect(healthStatus('critical').kind).toBe('danger')
    // One vocabulary: at risk is red like overdue; "needs follow-up" is the blue of "due soon".
    expect(healthStatus('at_risk').kind).toBe('danger')
    expect(healthStatus('attention').kind).toBe('attention')
    expect(healthStatus(73)).toEqual({ kind: 'ended', word: MISSING })
  })

  it('keeps the server order of reasons and words an unknown code readably', () => {
    const reasons = healthReasons([{ code: 'renewal_overdue' }, { code: 'seats_full' }, { code: 'brand_new_reason' }])
    expect(reasons[0]).toContain('عدّى')
    expect(reasons[1]).toContain('المقاعد')
    expect(reasons[2]).toContain('brand new reason')
    expect(healthReasons(null)).toEqual([])
    expect(healthReasons(undefined)).toEqual([])
  })
})

describe('overview distributions and strip', () => {
  const labels = { a: 'أ', b: 'ب', c: 'ج' }
  const kinds = { a: 'active', b: 'pending', c: 'ended' } as const

  it('scales to the largest value and keeps tiny values visible', () => {
    const rows = distribution({ a: 200, b: 1, c: 0, total: 201 }, ['a', 'b', 'c'], labels, kinds)
    expect(rows.map((row) => row.share)).toEqual([100, 1, 0])
    expect(rows.map((row) => row.value)).toEqual([200, 1, 0])
  })

  it('never yields NaN for empty, missing or broken counts', () => {
    for (const counts of [null, undefined, {}, { a: 0, b: 0, c: 0 }, { a: Number.NaN, b: -4 } as never]) {
      const rows = distribution(counts, ['a', 'b', 'c'], labels, kinds)
      expect(rows.every((row) => row.share === 0 && row.value === 0)).toBe(true)
    }
  })

  it('counts renewals per day of the strip and ignores overdue, far and undated ones', () => {
    const item = (daysRemaining: number | null) => ({ renewal: { daysRemaining } })
    const counts = stripCounts([item(0), item(3), item(3), item(30), item(31), item(-2), item(null), item(2.5)], 30)
    expect(counts).toHaveLength(31)
    expect(counts[0]).toBe(1)
    expect(counts[3]).toBe(2)
    expect(counts[30]).toBe(1)
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(4)
    expect(stripCounts([{ renewal: undefined as never }], 30).reduce((sum, value) => sum + value, 0)).toBe(0)
  })
})

describe('calendar grid from API days', () => {
  const month = (year: number, monthNumber: number, length: number) =>
    Array.from({ length }, (_, index) => ({ date: `${year}-${String(monthNumber).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`, count: 0, trials: 0 }))

  it('starts the week on Saturday', () => {
    expect(WEEKDAYS[0]).toBe('السبت')
    expect(WEEKDAYS[6]).toBe('الجمعة')
    expect(weekdayColumn('2026-12-05')).toBe(0) // Saturday
    expect(weekdayColumn('2026-12-01')).toBe(3) // Tuesday
    expect(weekdayColumn('2026-12-04')).toBe(6) // Friday
  })

  it('rejects impossible dates', () => {
    for (const date of ['2026-02-30', '2026-13-01', 'x', '', '2026-1-1']) expect(weekdayColumn(date), date).toBeNull()
  })

  it('pads December 2026 (starts on Tuesday) to whole weeks', () => {
    const days = month(2026, 12, 31)
    days[9] = { date: '2026-12-10', count: 3, trials: 1 }
    const weeks = calendarGrid(days, '2026-12-01')
    expect(weeks).toHaveLength(5)
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks[0]?.slice(0, 3)).toEqual([null, null, null])
    expect(weeks[0]?.[3]).toEqual({ date: '2026-12-01', day: 1, count: 0, trials: 0, today: true })
    const tenth = weeks.flat().find((cell) => cell?.date === '2026-12-10')
    expect(tenth).toMatchObject({ day: 10, count: 3, trials: 1, today: false })
    expect(weeks.flat().filter((cell) => cell !== null)).toHaveLength(31)
    expect(weeks.flat().filter((cell) => cell?.today)).toHaveLength(1)
  })

  it('needs six rows when a 31-day month starts on Friday, and no padding when February starts on Saturday', () => {
    expect(calendarGrid(month(2027, 1, 31))).toHaveLength(6) // 2027-01-01 is a Friday
    const february = calendarGrid(month(2025, 2, 28)) // 2025-02-01 is a Saturday
    expect(february).toHaveLength(4)
    expect(february.flat().every((cell) => cell !== null)).toBe(true)
  })

  it('takes the month length from the API, not from its own arithmetic', () => {
    expect(calendarGrid(month(2026, 2, 28)).flat().filter((cell) => cell !== null)).toHaveLength(28)
    expect(calendarGrid(month(2028, 2, 29)).flat().filter((cell) => cell !== null)).toHaveLength(29)
  })

  it('survives null counts, bad dates and an empty answer', () => {
    const weeks = calendarGrid([{ date: '2026-12-01', count: null, trials: undefined }, { date: 'nonsense', count: 4 }, { date: '2026-12-02', count: Number.NaN }], null)
    const cells = weeks.flat().filter((cell) => cell !== null)
    expect(cells).toHaveLength(2)
    expect(cells.every((cell) => cell.count === 0 && cell.trials === 0 && !cell.today)).toBe(true)
    expect(calendarGrid([])).toEqual([])
    expect(calendarGrid(null)).toEqual([])
    expect(calendarGrid(undefined)).toEqual([])
  })

  it('moves between months across the year boundary', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(shiftMonth('2026-06', 1)).toBe('2026-07')
    expect(shiftMonth('2026-13', 1)).toBeNull()
    expect(shiftMonth('junk', -1)).toBeNull()
  })

  it('reads the month from the link only when it is a month', () => {
    expect(monthOf('#/calendar?month=2026-12')).toBe('2026-12')
    expect(monthOf('#/calendar')).toBeNull()
    expect(monthOf('#/calendar?month=2026-00')).toBeNull()
    expect(monthOf('#/calendar?month=12-2026')).toBeNull()
  })

  it('titles months and days in Arabic with Latin digits, and never prints a bad date', () => {
    expect(monthTitle('2026-12')).toBe('ديسمبر 2026')
    expect(calendarDayTitle('2026-12-10')).toContain('الخميس')
    expect(calendarDayTitle('2026-12-10')).toContain('10')
    expect(calendarDayShort('2026-12-10')).toBe('10 ديسمبر')
    for (const value of [null, undefined, '', 'x', '2026-02-31', 5]) {
      expect(monthTitle(value)).toBe(MISSING)
      expect(calendarDayTitle(value)).toBe(MISSING)
      expect(calendarDayShort(value)).toBe(MISSING)
    }
  })
})

describe('forecast', () => {
  it('lists one amount per currency exactly as returned, with no conversion or cross-currency sum', () => {
    const amounts = forecastAmounts({ count: 3, unpriced: 0, amounts: [{ currency: 'EGP', count: 2, amountMinor: 149_800 }, { currency: 'USD', count: 1, amountMinor: 5_000 }] })
    expect(amounts).toHaveLength(2)
    expect(amounts[0]).toContain('1,498')
    expect(amounts[1]).toContain('50')
  })

  it('handles empty, missing and broken groups', () => {
    expect(forecastAmounts(null)).toEqual([])
    expect(forecastAmounts(undefined)).toEqual([])
    expect(forecastAmounts({ count: 0, unpriced: 0, amounts: [] })).toEqual([])
    expect(forecastAmounts({ count: 1, unpriced: 0, amounts: [{ currency: '', count: 1, amountMinor: 5 }, { currency: 'EGP', count: 1, amountMinor: Number.NaN }] })).toEqual([])
    expect(groupCount(null)).toBe(0)
    expect(groupCount({ count: Number.NaN } as never)).toBe(0)
    expect(groupCount({ count: 4, unpriced: 0, amounts: [] })).toBe(4)
    expect(unpricedNote({ count: 4, unpriced: 3, amounts: [] })).toContain('3')
    expect(unpricedNote({ count: 4, unpriced: 0, amounts: [] })).toBeNull()
    expect(unpricedNote(null)).toBeNull()
  })
})

describe('platform users', () => {
  it('builds the permission matrix rows from the API table', () => {
    const rows = permissionRows({ owner: ['platform:tenants:read', 'platform:users:manage'], admin: ['platform:tenants:read'], support: ['platform:tenants:read'] })
    expect(rows).toEqual([
      { permission: 'platform:tenants:read', roles: { owner: true, admin: true, support: true } },
      { permission: 'platform:users:manage', roles: { owner: true, admin: false, support: false } },
    ])
    expect(permissionRows(null)).toEqual([])
    expect(permissionRows({})).toEqual([])
  })

  it('labels known permissions in Arabic and shows an unknown one as it is', () => {
    expect(permissionLabel('platform:users:manage')).toEqual({ text: 'إدارة مستخدمي المنصة', translated: true })
    expect(permissionLabel('platform:new:thing')).toEqual({ text: 'platform:new:thing', translated: false })
    expect(permissionLabel('constructor').translated).toBe(false)
  })

  it('turns the last-owner and self protections into clear Arabic', () => {
    expect(staffError(new ApiError(409, 'CONFLICT', 'The platform must keep at least one active owner')).message).toContain('مالك نشط واحد')
    expect(staffError(new ApiError(409, 'CONFLICT', 'You cannot change your own role or status')).message).toContain('بنفسك')
    expect(staffError(new ApiError(409, 'CONFLICT', 'A user with this email already exists'))).toEqual({ field: 'email', message: 'البريد ده مسجّل بالفعل لمستخدم تاني.' })
    expect(staffError(new ApiError(409, 'CONFLICT', 'Two-step verification is not on for this account')).message).toContain('مش مفعّل')
    expect(staffError(new ApiError(409, 'CONFLICT', 'Only an active account can be disabled')).message).toContain('حدّث القائمة')
  })

  it('points a wrong step-up password at its field', () => {
    expect(staffError(new ApiError(403, 'INVALID_CURRENT_PASSWORD', 'x'))).toEqual({ field: 'currentPassword', message: 'كلمة السر غير صحيحة' })
  })

  it('explains a refusal by role and password policy issues', () => {
    expect(staffError(new ApiError(403, 'FORBIDDEN', 'x')).message).toContain('للمالك بس')
    expect(staffError(new ApiError(400, 'VALIDATION_ERROR', 'x', [{ path: 'password', message: 'Password is too common' }]))).toEqual({
      field: 'password',
      message: 'كلمة السر شائعة جداً. اختار كلمة أصعب.',
    })
    expect(staffError(new Error('boom')).field).toBeNull()
    expect(staffError(new Error('boom')).message).not.toMatch(BAD)
  })
})

describe('renew and change plan', () => {
  it('accepts whole days from 1 to 1830 only', () => {
    expect(parseRenewDays('30')).toBe(30)
    expect(parseRenewDays(' 1830 ')).toBe(1830)
    for (const text of ['0', '1831', '-5', '3.5', '', 'abc', '1e2', '٣٠']) expect(parseRenewDays(text), text).toBeNull()
  })

  it('words the API refusals', () => {
    expect(renewError(new ApiError(409, 'CONFLICT', 'This subscription was changed meanwhile, reload it and try again'))).toContain('اتغيّر')
    expect(renewError(new ApiError(409, 'CONFLICT', 'The subscription is already on this plan'))).toContain('بالفعل')
    expect(renewError(new ApiError(409, 'CONFLICT', 'Only a running subscription can change its plan'))).toContain('الشغّال')
    expect(renewError(new ApiError(409, 'CONFLICT', 'Cannot renew this subscription'))).toContain('مش متاحة')
    expect(renewError(new ApiError(400, 'BAD_REQUEST', 'The end of the period must be in the future'))).toContain('المستقبل')
    expect(renewError(new ApiError(400, 'BAD_REQUEST', 'The end of the period cannot be more than 5 years away'))).toContain('5 سنين')
    expect(renewError(new ApiError(404, 'NOT_FOUND', 'x'))).toContain('مش موجود')
  })
})

describe('settings rows', () => {
  it('explains every setting and prints «غير محدد» for anything missing', () => {
    for (const settings of [null, undefined, {}, { renewalReminders: null, sessions: null, accountEmail: null } as never]) {
      const rows = settingRows(settings)
      expect(rows.length).toBeGreaterThan(8)
      for (const row of rows) {
        expect(row.value).not.toMatch(BAD)
        expect(row.note.length).toBeGreaterThan(10)
      }
      expect(rows.find((row) => row.key === 'timeZone')?.value).toBe(MISSING)
    }
  })

  it('shows real values', () => {
    const rows = settingRows({
      environment: 'production',
      timeZone: 'Africa/Cairo',
      instances: 2,
      sharedState: 'database',
      accountEmail: { enabled: false, transport: 'log' },
      renewalReminders: { enabled: true, leadDays: [7, 1] },
      sessions: { accessTokenTtlSeconds: 900, refreshTokenTtlDays: 30 },
      trials: { source: 'plan_version' },
    } as never)
    const value = (key: string) => rows.find((row) => row.key === key)?.value
    expect(value('timeZone')).toBe('القاهرة')
    expect(rows.find((row) => row.key === 'timeZone')?.raw).toBe('Africa/Cairo')
    expect(value('sharedState')).toBe('قاعدة البيانات')
    expect(value('accountEmail')).toBe('متوقف')
    expect(value('reminders')).toBe('مفعّل')
    expect(value('leadDays')).toContain('7 أيام ويوم واحد')
    expect(value('accessToken')).toContain('15')
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length)
  })
})

describe('orMissing', () => {
  it('never returns an empty or non-text value', () => {
    for (const value of [null, undefined, '', '   ', 0, {}]) expect(orMissing(value)).toBe(MISSING)
    expect(orMissing('القاهرة')).toBe('القاهرة')
  })
})

describe('first sign-in of a new staff account', () => {
  it('asks for a change only when the server says so', () => {
    expect(mustChangePassword({ mustChangePassword: true })).toBe(true)
    expect(mustChangePassword({ mustChangePassword: false })).toBe(false)
    expect(mustChangePassword({})).toBe(false)
    expect(mustChangePassword({ mustChangePassword: null })).toBe(false)
    expect(mustChangePassword(null)).toBe(false)
  })

  it('needs the received password and a different new one', () => {
    const fine = { password: null, confirm: null }
    expect(firstPasswordProblems('', 'a-long-new-password-1', fine)).toEqual({ current: 'اكتب كلمة السر اللي استلمتها.', password: null, confirm: null })
    expect(firstPasswordProblems('same-password-12345', 'same-password-12345', fine).password).toBe('اختار كلمة مختلفة عن اللي استلمتها.')
    expect(firstPasswordProblems('old-password-12345', 'new-password-12345', fine)).toEqual({ current: null, password: null, confirm: null })
    // مشكلة الكلمة الجديدة نفسها (قصيرة مثلاً) بتتقدّم على «مختلفة».
    expect(firstPasswordProblems('short', 'short', { password: 'قصيرة', confirm: null }).password).toBe('قصيرة')
  })
})

describe('activityLabel', () => {
  const known = (code: string) => (code === 'subscription.renewed' ? 'تجديد اشتراك' : code)
  it('names dashboard events, falls back to the general dictionary, and never shows a bare code', () => {
    expect(activityLabel('subscription.plan_changed', known)).toBe('تغيير الباقة')
    expect(activityLabel('tenant.profile_updated', known)).toBe('تعديل بيانات الشركة من المنصة')
    expect(activityLabel('subscription.renewed', known)).toBe('تجديد اشتراك')
    expect(activityLabel('something.new', known)).toBe('حدث آخر (something.new)')
    expect(activityLabel(null, known)).toBe(MISSING)
    expect(activityLabel('', known)).toBe(MISSING)
  })
})
