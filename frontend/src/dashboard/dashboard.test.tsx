import { describe, expect, it } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { RenewalCalendar, RenewalItem } from '../api/dashboard.ts'
import { adminNavFor, distribution } from '../lib/dashboard.ts'
import { pageTitle } from '../lib/page-title.ts'
import { isKnownCompanyHash, isKnownPlatformHash, isKnownPublicHash } from '../lib/routes.ts'
import { CalendarMonth } from './CalendarPage.tsx'
import { CommandButton } from './CommandBox.tsx'
import { Distribution, LoadGate } from './parts.tsx'
import { Timetable } from './RenewalsPage.tsx'
import { RenewModal } from './SubscriptionModals.tsx'
import { RenewalsStrip } from './RenewalsStrip.tsx'

// Static markup (vitest runs in node, no DOM). Dialogs, focus and the keyboard are covered by the browser
// runs (scripts/visual-check.mjs and e2e/journeys.test.mjs).
const html = (element: ReactElement) => renderToStaticMarkup(element)
const count = (text: string, part: string) => text.split(part).length - 1
const BAD = /NaN|null|undefined|Infinity|Invalid Date/
const noInlineStyle = (text: string) => !/\sstyle=/.test(text)

const ID = '0b7e2d1c-3a4f-4c5d-8e9f-a1b2c3d4e5f6'
const item = (over: Partial<RenewalItem> = {}): RenewalItem =>
  ({
    subscriptionId: 's1',
    tenantId: ID,
    tenantName: 'شركة عيّنة 1',
    tenantStatus: 'active',
    productCode: 'stark',
    productName: 'STARK',
    planCode: 'pro',
    status: 'active',
    entitled: true,
    renewal: { endsAt: '2026-12-10T10:00:00.000Z', daysRemaining: 9, state: 'active', band: 'within_14' },
    price: { priceMinor: 99_900, currency: 'EGP', billingPeriod: 'monthly' },
    ...over,
  }) as RenewalItem

describe('renewals timetable', () => {
  it('puts the 30-day ruler in the header and a mark in every row', () => {
    const markup = html(<Timetable items={[item(), item({ subscriptionId: 's2', tenantName: 'شركة عيّنة 2' })]} manage onRenew={() => undefined} />)
    expect(count(markup, 'timetable-scale')).toBe(1)
    expect(count(markup, 'timetable-mark')).toBe(2)
    expect(markup).toContain(`href="#/company?id=${ID}"`)
    expect(markup).toContain('باقي 9 أيام')
    expect(markup).toContain('data-days="9"')
    expect(markup).toContain('data-band="within_14"')
    // Each renewal is rendered twice: the table row, and the compact two-line row shown under 720px.
    expect(count(markup, '>تجديد<')).toBe(4)
    expect(count(markup, 'class="row-item"')).toBe(2)
    expect(count(markup, 'class="row-ruler"')).toBe(2)
    expect(noInlineStyle(markup)).toBe(true)
  })

  it('writes the price unit once in the column header when every row shares it, and per row when they differ', () => {
    const same = html(<Timetable items={[item(), item({ subscriptionId: 's2' })]} manage={false} onRenew={() => undefined} />)
    const table = same.slice(0, same.indexOf('</table>'))
    expect(count(table, 'ج.م. / شهر')).toBe(1)
    expect(table).toContain('<span class="th-unit"> (ج.م. / شهر)</span>')
    const mixed = html(<Timetable items={[item(), item({ subscriptionId: 's2', price: { priceMinor: 99_900, currency: 'EGP', billingPeriod: 'yearly' } as never })]} manage={false} onRenew={() => undefined} />)
    const mixedTable = mixed.slice(0, mixed.indexOf('</table>'))
    expect(mixedTable).not.toContain('th-unit')
    expect(mixedTable).toContain('ج.م. / شهر')
    expect(mixedTable).toContain('ج.م. / سنة')
  })

  it('shows the day scale once above the compact rows', () => {
    const markup = html(<Timetable items={[item(), item({ subscriptionId: 's2' })]} manage onRenew={() => undefined} />)
    expect(count(markup, 'class="rows-scale"')).toBe(1)
    expect(markup).toContain('class="rows rows-timetable"')
  })

  it('hides the renew action from a read-only role', () => {
    const markup = html(<Timetable items={[item()]} manage={false} onRenew={() => undefined} />)
    expect(markup).not.toContain('>تجديد<')
    expect(markup).not.toContain('<button')
  })

  it('never prints a missing value: no price, no end date, no renewal at all', () => {
    const markup = html(
      <Timetable
        items={[
          item({ price: null, renewal: { endsAt: null, daysRemaining: null, state: 'no_end_date', band: 'none' } }),
          item({ subscriptionId: 's3', renewal: undefined as never, price: undefined as never }),
        ]}
        manage
        onRenew={() => undefined}
      />,
    )
    expect(markup).not.toMatch(BAD)
    expect(markup).toContain('غير محدد')
    expect(markup).toContain('من غير تاريخ انتهاء')
  })
})

describe('renewals strip', () => {
  const counts = Array.from({ length: 31 }, () => 0)

  it('draws one square per subscription in its day column, accent within 7 days, and links the day to the renewals table', () => {
    const markup = html(<RenewalsStrip counts={counts.map((_, day) => (day === 3 ? 2 : day === 20 ? 1 : 0))} overdue={0} summary="3 اشتراكات" />)
    expect(count(markup, 'daystrip-mark-attention')).toBe(2)
    expect(count(markup, 'class="daystrip-mark ')).toBe(3)
    expect(count(markup, 'class="daystrip-cell')).toBe(32)
    expect(markup).toContain('aria-label="3 اشتراكات"')
    expect(markup).toContain('href="#/renewals?within=7&amp;overdue=0"')
    expect(markup).toContain('href="#/renewals?overdue=0"')
    expect(markup).toContain('بعد 3 أيام: اشتراكين')
    expect(noInlineStyle(markup)).toBe(true)
  })

  it('caps a busy day at four squares and writes the count; overdue has its own zone before today', () => {
    const markup = html(<RenewalsStrip counts={counts.map((_, day) => (day === 10 ? 12 : 0))} overdue={2} summary="x" />)
    expect(count(markup, 'daystrip-mark-normal')).toBe(4)
    expect(markup).toContain('>12<')
    expect(count(markup, 'daystrip-mark-danger')).toBe(2)
    expect(markup.indexOf('data-day="overdue"')).toBeLessThan(markup.indexOf('data-day="0"'))
    expect(markup).toContain('متأخر</span><span class="sr-only">: اشتراكين</span>')
  })

  it('draws empty columns for no renewals, and nothing broken for a missing overdue count', () => {
    const markup = html(<RenewalsStrip counts={counts} overdue={null} summary="x" />)
    expect(count(markup, 'class="daystrip-mark ')).toBe(0)
    expect(count(markup, '<a ')).toBe(0)
    expect(markup).not.toMatch(BAD)
  })
})

describe('calendar month', () => {
  const days = Array.from({ length: 31 }, (_, index) => ({ date: `2026-12-${String(index + 1).padStart(2, '0')}`, count: 0, trials: 0, items: [] as RenewalItem[] }))
  days[9] = { date: '2026-12-10', count: 7, trials: 1, items: [item()] }
  const calendar = { month: '2026-12', timeZone: 'Africa/Cairo', itemsPerDay: 5, total: 7, days } as unknown as RenewalCalendar

  it('lays the API days on a Saturday-first grid and marks today', () => {
    const markup = html(<CalendarMonth calendar={calendar} today="2026-12-01" />)
    expect(markup.indexOf('السبت')).toBeLessThan(markup.indexOf('الأحد'))
    expect(count(markup, 'class="cal-cell"')).toBe(31)
    expect(count(markup, 'data-today="true"')).toBe(1)
    expect(markup).toContain('data-date="2026-12-10"')
    expect(noInlineStyle(markup)).toBe(true)
  })

  it('selects today by default and lists a day with no renewals as one factual sentence', () => {
    const markup = html(<CalendarMonth calendar={calendar} today="2026-12-01" />)
    expect(markup).toContain('data-selected-day="2026-12-01"')
    expect(markup).toContain('مفيش اشتراك ينتهي في اليوم ده.')
  })

  it('selects the first busy day when today is outside the month, and and asks for the rest of a day that has more', () => {
    const markup = html(<CalendarMonth calendar={calendar} today="2026-11-30" />)
    expect(markup).toContain('data-selected-day="2026-12-10"')
    expect(markup).toContain('شركة عيّنة 1')
    // The month answer carries 1 of the day's 7: the panel says it is loading the rest, never «الخادم».
    expect(markup).toContain('جاري تحميل باقي اشتراكات اليوم')
    expect(markup).not.toContain('الخادم')
    expect(count(markup, 'data-today="true"')).toBe(0)
  })

  it('survives an empty or missing month', () => {
    for (const broken of [{ month: '2026-12', total: 0, days: [] }, { month: null, days: null }, {}]) {
      const markup = html(<CalendarMonth calendar={broken as unknown as RenewalCalendar} today={null} />)
      expect(markup).not.toMatch(BAD)
      expect(markup).toContain('مفيش اشتراك ينتهي في الشهر ده.')
    }
  })
})

describe('distribution and load gate', () => {
  it('writes every state with its word, bar and value, zero included', () => {
    const rows = distribution({ active: 12, suspended: 0, closed: 3 }, ['active', 'suspended', 'closed'], { active: 'نشطة', suspended: 'معلّقة', closed: 'مغلقة' }, { active: 'active', suspended: 'danger', closed: 'ended' })
    const markup = html(<Distribution label="الشركات حسب الحالة" rows={rows} />)
    expect(count(markup, 'class="dist-row"')).toBe(3)
    for (const word of ['نشطة', 'معلّقة', 'مغلقة', '>12<', '>0<', '>3<']) expect(markup).toContain(word)
    expect(markup).not.toMatch(BAD)
    expect(noInlineStyle(markup)).toBe(true)
  })

  it('shows loading, then the error with a retry, then the content', () => {
    expect(html(<LoadGate state={{ status: 'loading' }} retry={() => undefined}>{() => <p>x</p>}</LoadGate>)).toContain('جاري التحميل')
    const failed = html(<LoadGate state={{ status: 'error', message: 'الخادم مشغول' }} retry={() => undefined}>{() => <p>x</p>}</LoadGate>)
    expect(failed).toContain('الخادم مشغول')
    expect(failed).toContain('إعادة المحاولة')
    expect(html(<LoadGate state={{ status: 'ready', data: 5 }} retry={() => undefined}>{(value) => <p>{value}</p>}</LoadGate>)).toBe('<p>5</p>')
  })
})

describe('shell wiring', () => {
  it('gives the quick search a visible, labelled button in both shell places', () => {
    expect(html(<CommandButton variant="side" onOpen={() => undefined} />)).toContain('بحث سريع')
    expect(html(<CommandButton variant="bar" onOpen={() => undefined} />)).toContain('aria-label="بحث سريع"')
  })

  it('knows every dashboard route on the platform side only, each with its own tab title', () => {
    const titles = new Set<string>()
    for (const entry of adminNavFor('owner')) {
      expect(isKnownPlatformHash(entry.href), entry.href).toBe(true)
      titles.add(pageTitle('platform', entry.href))
    }
    expect(titles.size).toBe(adminNavFor('owner').length)
    expect(pageTitle('platform', `#/company?id=${ID}`)).toBe('ملف الشركة | AXOR')
    for (const hash of ['#/company', '#/renewals', '#/calendar', '#/forecast', '#/staff', '#/settings']) {
      expect(isKnownPlatformHash(hash), hash).toBe(true)
      expect(isKnownPublicHash(hash), hash).toBe(false)
      expect(isKnownCompanyHash(hash), hash).toBe(false)
      expect(pageTitle('company', hash)).toBe('الصفحة مش موجودة | AXOR')
    }
  })
})

describe('renew dialog', () => {
  it('offers the either/or as two real radio inputs and three presets beside the days field', () => {
    const markup = html(<RenewModal subscriptionId="s1" subject="شركة عيّنة 1" endLabel={null} onDone={() => undefined} onClose={() => undefined} />)
    expect(count(markup, 'type="radio"')).toBe(2)
    expect(count(markup, 'name="renew-mode"')).toBe(2)
    expect(count(markup, 'class="choice-option"')).toBe(2)
    const presets = markup.slice(markup.indexOf('class="presets"'))
    expect(count(presets.slice(0, presets.indexOf('</div>')), 'class="preset"')).toBe(3)
    // A preset only fills the field: the field is the single value, so no preset is shown as selected.
    expect(presets.slice(0, presets.indexOf('</div>'))).not.toContain('aria-pressed')
    expect(markup).toContain('for="renew-days"')
    expect(markup).toContain('aria-describedby="renew-days-hint"')
    expect(noInlineStyle(markup)).toBe(true)
    expect(markup).not.toMatch(BAD)
  })
  it('shows the new end before confirming only when it can be computed, and the plan price when there is one', () => {
    const none = html(<RenewModal subscriptionId="s1" subject="شركة عيّنة 1" endLabel={null} onDone={() => undefined} onClose={() => undefined} />)
    expect(none).not.toContain('النهاية الجديدة')
    expect(none).not.toContain('data-renew-preview')

    const end = new Date(Date.now() + 10 * 86_400_000).toISOString()
    const running = html(
      <RenewModal subscriptionId="s1" subject="شركة عيّنة 1" endLabel={null} current={{ status: 'active', periodEnd: end }} price={{ priceMinor: 49900, currency: 'EGP', billingPeriod: 'monthly' }} onDone={() => undefined} onClose={() => undefined} />,
    )
    expect(count(running, 'النهاية الجديدة')).toBe(1)
    expect(running).toContain('class="value value-date"')
    expect(running).toContain('سعر الباقة')
    expect(running).toContain('499')
    expect(running).not.toMatch(BAD)

    // A trial row of the renewals list: the stored period end is not known, so there is no guess.
    const unknown = html(<RenewModal subscriptionId="s1" subject="شركة عيّنة 1" endLabel={null} current={{ status: 'trialing', periodEnd: undefined }} onDone={() => undefined} onClose={() => undefined} />)
    expect(unknown).not.toContain('النهاية الجديدة')
  })
})
