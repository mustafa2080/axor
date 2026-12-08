import { describe, expect, it } from 'vitest'
import { nearestRenewal, renewalStateLabel, renewalView, seatFigure } from './renewal-view.ts'
import type { RenewalSource } from './renewal-view.ts'

const BAD = /NaN|null|undefined|Infinity|Invalid Date/
const sub = (status: RenewalSource['status'], renewal: RenewalSource['renewal'], trialDays: number | null = 14): RenewalSource => ({
  status,
  renewal,
  version: { trialDays },
})

describe('renewalView', () => {
  it('تجربة: الأيام من الخادم زي ما هي، والمدة الكلية من أيام التجربة', () => {
    const view = renewalView(sub('trialing', { endsAt: '2026-12-15T10:00:00.000Z', daysRemaining: 12, state: 'trial', band: 'within_14' }))
    expect(view).toMatchObject({ state: 'trial', daysRemaining: 12, totalDays: 14, rulerStatus: null, statusKind: 'pending', attention: false })
    expect(view.statusLabel).toBe('تجربة')
    expect(view.periodLabel).toBe('التجربة المجانية')
    expect(view.endLabel).not.toBeNull()
    expect(view.note).toContain('مفيش دفع أونلاين')
    expect(view.note).toContain('إدارة المنصة')
  })

  it('نشط بعيد: حالة عادية ومن غير مدة كلية (العميل ما بيخمّنش طول الفترة)', () => {
    const view = renewalView(sub('active', { endsAt: '2027-03-01T00:00:00.000Z', daysRemaining: 90, state: 'active', band: 'later' }))
    expect(view).toMatchObject({ state: 'active', daysRemaining: 90, totalDays: null, statusKind: 'active', attention: false })
    expect(view.periodLabel).toBe('فترة الاشتراك')
  })

  it('خلال 7 أيام: محتاج انتباه', () => {
    expect(renewalView(sub('active', { endsAt: '2026-12-05T00:00:00.000Z', daysRemaining: 4, state: 'active', band: 'within_7' }))).toMatchObject({
      statusKind: 'attention',
      attention: true,
    })
    // band غايب أو غلط: الرقم لوحده كفاية.
    expect(renewalView(sub('trialing', { endsAt: '2026-12-05T00:00:00.000Z', daysRemaining: 7, state: 'trial', band: 'x' as 'none' })).attention).toBe(true)
  })

  it('بينتهي النهارده: صفر يفضل صفر والجملة بتقولها', () => {
    const view = renewalView(sub('active', { endsAt: '2026-12-01T21:00:00.000Z', daysRemaining: 0, state: 'active', band: 'within_7' }))
    expect(view.daysRemaining).toBe(0)
    expect(view.attention).toBe(true)
    expect(view.note).toContain('بتنتهي النهارده')
  })

  it('منتهي: المسطرة «انتهى» والأيام بالسالب محفوظة', () => {
    const view = renewalView(sub('expired', { endsAt: '2026-11-20T00:00:00.000Z', daysRemaining: -11, state: 'expired', band: 'overdue' }))
    expect(view).toMatchObject({ state: 'expired', rulerStatus: 'expired', daysRemaining: -11, statusKind: 'ended', attention: true })
  })

  it('متأخر السداد: خطر', () => {
    expect(renewalView(sub('past_due', { endsAt: '2026-11-29T00:00:00.000Z', daysRemaining: -2, state: 'past_due', band: 'overdue' }))).toMatchObject({
      state: 'past_due',
      statusKind: 'danger',
      rulerStatus: null,
    })
  })

  it('ملغي: حالة منتهية هادية', () => {
    expect(renewalView(sub('canceled', { endsAt: '2026-12-20T00:00:00.000Z', daysRemaining: 19, state: 'canceled', band: 'none' }))).toMatchObject({
      state: 'canceled',
      rulerStatus: 'cancelled',
      statusKind: 'ended',
      attention: false,
    })
  })

  it('من غير تاريخ انتهاء: مفيش رقم ومفيش تاريخ', () => {
    const view = renewalView(sub('active', { endsAt: null, daysRemaining: null, state: 'no_end_date', band: 'none' }))
    expect(view).toMatchObject({ state: 'no_end_date', daysRemaining: null, endLabel: null })
    expect(view.statusLabel).toBe('من غير تاريخ انتهاء')
  })

  it('renewal غايب أو كله null أو قيم بايظة: كلمة الحالة من status ومفيش null ولا NaN في أي نص', () => {
    const sources: RenewalSource[] = [
      { status: 'trialing' },
      { status: 'active', renewal: null, version: null },
      { status: 'expired', renewal: {}, version: { trialDays: null } },
      sub('trialing', { endsAt: 'مش تاريخ', daysRemaining: Number.NaN, state: 'x' as 'trial', band: 'y' as 'none' }, Number.NaN),
      sub('active', { endsAt: undefined as unknown as null, daysRemaining: Infinity, state: null as unknown as 'trial', band: null as unknown as 'none' }),
      { status: 'weird' as 'active', renewal: null },
    ]
    for (const source of sources) {
      const view = renewalView(source)
      expect(JSON.stringify([view.statusLabel, view.note, view.periodLabel, view.endLabel ?? ''])).not.toMatch(BAD)
      expect(view.endLabel).toBeNull()
      expect(view.daysRemaining === null || Number.isInteger(view.daysRemaining)).toBe(true)
      expect(view.totalDays === null || Number.isInteger(view.totalDays)).toBe(true)
      expect(Object.values(renewalStateLabel)).toContain(view.statusLabel)
    }
    expect(renewalView({ status: 'trialing' }).state).toBe('trial')
    expect(renewalView({ status: 'weird' as 'active', renewal: null }).state).toBe('no_end_date')
  })
})

describe('nearestRenewal', () => {
  it('أقل أيام بين الاشتراكات الشغّالة بس', () => {
    const items = [
      sub('active', { endsAt: '2027-01-01T00:00:00.000Z', daysRemaining: 31, state: 'active', band: 'later' }),
      sub('trialing', { endsAt: '2026-12-10T00:00:00.000Z', daysRemaining: 9, state: 'trial', band: 'within_14' }),
      sub('canceled', { endsAt: '2026-12-02T00:00:00.000Z', daysRemaining: 1, state: 'canceled', band: 'none' }),
      sub('expired', { endsAt: '2026-11-02T00:00:00.000Z', daysRemaining: -29, state: 'expired', band: 'overdue' }),
    ]
    expect(nearestRenewal(items)?.days).toBe(9)
  })
  it('null لو مفيش اشتراك شغّال ليه رقم', () => {
    expect(nearestRenewal([])).toBeNull()
    expect(nearestRenewal(null)).toBeNull()
    expect(nearestRenewal(undefined)).toBeNull()
    expect(nearestRenewal([sub('active', { endsAt: null, daysRemaining: null, state: 'no_end_date', band: 'none' })])).toBeNull()
  })
})

describe('seatFigure', () => {
  it('المستخدم من الحد', () => {
    expect(seatFigure({ used: 3, limit: 25 })).toEqual({ value: 3, unit: 'من 25', label: 'المقاعد المستخدمة' })
    expect(seatFigure({ used: 0, limit: 0 })).toEqual({ value: 0, unit: 'من 0', label: 'المقاعد المستخدمة' })
  })
  it('من غير حد', () => {
    expect(seatFigure({ used: 3, limit: null })?.unit).toBe('من غير حد')
    expect(seatFigure({ used: 3 })?.unit).toBe('من غير حد')
  })
  it('قيمة غايبة أو بايظة: مفيش رقم خالص', () => {
    expect(seatFigure(null)).toBeUndefined()
    expect(seatFigure(undefined)).toBeUndefined()
    expect(seatFigure({ used: null, limit: 5 })).toBeUndefined()
    expect(seatFigure({ used: Number.NaN, limit: 5 })).toBeUndefined()
    expect(seatFigure({ used: -1, limit: 5 })).toBeUndefined()
  })
})
