import { describe, expect, it } from 'vitest'
import { byCode, byDay, byId, byOption, byText, dayRange, filtersHref, readFilters } from './list-filters.ts'

const SPEC = { q: byText, status: byOption(['open', 'closed']), product: byCode, company: byId, from: byDay }
const EMPTY = { q: null, status: null, product: null, company: null, from: null }

describe('فلاتر القوائم في الرابط (ADR-0068)', () => {
  it('الرابط بيرجّع نفس الفلاتر اللي اتكتبت فيه، بالعربي والمسافات والعلامات', () => {
    const values = { ...EMPTY, q: 'النيل & شركاه = 100%', status: 'open' as const, from: '2026-02-28' }
    const href = filtersHref('#/tickets?old=1', values)
    expect(href.startsWith('#/tickets?')).toBe(true)
    expect(readFilters(href, SPEC)).toEqual(values)
  })

  it('من غير فلاتر: رابط الصفحة نضيف', () => {
    expect(filtersHref('#/audit?from=2026-01-01', EMPTY)).toBe('#/audit')
    expect(readFilters('#/audit', SPEC)).toEqual(EMPTY)
  })

  it('أي قيمة مش مفهومة في رابط مكتوب بالإيد بتتشال', () => {
    expect(readFilters('#/x?q=%20%20&status=deleted&product=a%20b&company=12&from=2026-02-30', SPEC)).toEqual(EMPTY)
  })

  it('البحث: المسافات وحروف التحكم بتبقى مسافة واحدة، وبحد أقصى 100 حرف', () => {
    expect(byText('  شركة \t\u0000 النيل ')).toBe('شركة النيل')
    expect(byText('أ'.repeat(150))).toHaveLength(100)
  })

  it('سنة لسه بتتكتب مش يوم', () => {
    expect(['0002-01-01', '0202-01-01', '2026-01-01', '2026-13-01', '2200-01-01', ''].map(byDay)).toEqual([null, null, '2026-01-01', null, null, null])
  })

  it('مدى الأيام عمره ما بيبقى مقلوب: الطرف اللي اتغيّر بيكسب', () => {
    const range = { from: '2026-05-10', to: '2026-05-20' }
    expect(dayRange(range, { from: '2026-05-25' })).toEqual({ from: '2026-05-25', to: '2026-05-25' })
    expect(dayRange(range, { to: '2026-05-01' })).toEqual({ from: '2026-05-01', to: '2026-05-01' })
    expect(dayRange(range, { to: null })).toEqual({ from: '2026-05-10', to: null })
  })
})
