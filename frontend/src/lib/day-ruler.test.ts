import { describe, expect, it } from 'vitest'
import { OVERDUE_DAYS, RULER, SCALE_DAYS, cleanDays, countdownModel, dayX, daysPhrase, daysUnit, markModel, rulerGeometry } from './day-ruler.ts'

const BAD: unknown[] = [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '14', {}, [], true]

describe('day ruler: geometry', () => {
  it('draws no ruler for a missing, broken or non-positive length', () => {
    for (const value of [...BAD, 0, -3, 0.5]) expect(rulerGeometry(value)).toBeNull()
    for (const value of BAD) expect(cleanDays(value)).toBeNull()
    expect(cleanDays(14.9)).toBe(14)
  })

  it('has one tick per day, a long tick with its number every seventh day, and the last day labelled', () => {
    const geometry = rulerGeometry(14)
    expect(geometry).not.toBeNull()
    if (geometry === null) return
    expect(geometry.unit).toBe(1)
    expect(geometry.ticks.map((tick) => tick.day)).toEqual(Array.from({ length: 15 }, (_, day) => day))
    expect(geometry.ticks.filter((tick) => tick.major).map((tick) => tick.day)).toEqual([0, 7, 14])
    expect(geometry.ticks.filter((tick) => tick.label !== null).map((tick) => tick.label)).toEqual(['7', '14'])
  })

  it('runs time from the start side to the end side: right to left in RTL, left to right in LTR', () => {
    const rtl = rulerGeometry(14)
    const ltr = rulerGeometry(14, { direction: 'ltr' })
    if (rtl === null || ltr === null) throw new Error('no geometry')
    expect(rtl.startX).toBe(rtl.width - RULER.pad)
    expect(rtl.endX).toBe(RULER.pad)
    expect(dayX(7, rtl)).toBe((rtl.startX + rtl.endX) / 2)
    expect(dayX(1, rtl)).toBeLessThan(dayX(0, rtl))
    expect(ltr.startX).toBe(RULER.pad)
    expect(dayX(1, ltr)).toBeGreaterThan(dayX(0, ltr))
    expect(rtl.width).toBe(ltr.width)
  })

  it('keeps every tick and label inside the drawing', () => {
    for (const days of [1, 2, 7, 14, 30, 31, 45, 62, 63, 90, 365, 366, 730, 3660]) {
      const geometry = rulerGeometry(days)
      if (geometry === null) throw new Error(`no geometry for ${days}`)
      for (const tick of geometry.ticks) {
        expect(tick.x).toBeGreaterThanOrEqual(RULER.pad)
        expect(tick.x).toBeLessThanOrEqual(geometry.width - RULER.pad)
      }
      expect(geometry.ticks.at(-1)?.day).toBe(days)
      expect(geometry.ticks.at(-1)?.label).toBe(String(days))
      expect(geometry.width).toBeLessThanOrEqual(1100)
    }
  })

  it('draws weeks, then months, for long periods instead of thousands of ticks', () => {
    expect(rulerGeometry(62)?.unit).toBe(1)
    expect(rulerGeometry(365)?.unit).toBe(7)
    expect(rulerGeometry(730)?.unit).toBe(30)
    expect(rulerGeometry(365)?.ticks.length).toBeLessThan(60)
    // A wrong, huge number is clamped to ten years.
    expect(rulerGeometry(1_000_000)?.totalDays).toBe(3660)
    expect(rulerGeometry(1_000_000)?.ticks.length).toBeLessThan(130)
  })

  it('never lets the last number collide with the one before it', () => {
    for (let days = 1; days <= 800; days += 1) {
      const geometry = rulerGeometry(days)
      if (geometry === null) throw new Error(`no geometry for ${days}`)
      const xs = geometry.ticks.filter((tick) => tick.label !== null).map((tick) => tick.x)
      for (let index = 1; index < xs.length; index += 1) {
        expect(Math.abs((xs[index] ?? 0) - (xs[index - 1] ?? 0))).toBeGreaterThanOrEqual(24)
      }
    }
  })

  it('adds room after the end for overdue days, capped by the period', () => {
    const plain = rulerGeometry(30)
    const late = rulerGeometry(30, { extraDays: 7 })
    if (plain === null || late === null) throw new Error('no geometry')
    expect(late.width).toBeGreaterThan(plain.width)
    expect(late.endX).toBeGreaterThan(RULER.pad)
    expect(rulerGeometry(3, { extraDays: 50 })?.width).toBe(rulerGeometry(3, { extraDays: 3 })?.width)
    expect(rulerGeometry(30, { extraDays: Number.NaN })?.width).toBe(plain.width)
  })
})

describe('day ruler: words', () => {
  it('uses the Arabic plural forms', () => {
    expect([1, 2, 3, 10, 11, 14, 30].map(daysPhrase)).toEqual(['يوم واحد', 'يومين', '3 أيام', '10 أيام', '11 يوم', '14 يوم', '30 يوم'])
    expect([0, 1, 2, 3, 10, 11, 212].map(daysUnit)).toEqual(['يوم', 'يوم', 'يوم', 'أيام', 'أيام', 'يوم', 'يوم'])
  })
})

describe('day ruler: countdown on the shared 30-day scale', () => {
  it('active inside the scale: a ruler with the end day marked', () => {
    expect(countdownModel({ daysRemaining: 9 })).toEqual({ state: 'active', ruler: true, endDay: 9, figure: 9, words: 'باقي 9 أيام', ariaLabel: 'باقي 9 أيام على مقياس 30 يوم' })
    expect(countdownModel({ daysRemaining: 2 }).endDay).toBe(2)
    expect(countdownModel({ daysRemaining: SCALE_DAYS }).ruler).toBe(true)
  })

  it('more than 30 days left: the number and words, no ruler', () => {
    const far = countdownModel({ daysRemaining: 212 })
    expect(far).toMatchObject({ state: 'active', ruler: false, figure: 212, words: 'باقي 212 يوم' })
  })

  it('ends today', () => {
    expect(countdownModel({ daysRemaining: 0 })).toMatchObject({ state: 'today', ruler: true, endDay: 0, figure: 0, words: 'ينتهي اليوم' })
  })

  it('overdue: the real number in words, the mark on the other side of today, capped at seven days', () => {
    expect(countdownModel({ daysRemaining: -3 })).toMatchObject({ state: 'overdue', ruler: true, endDay: -3, figure: 3, words: 'متأخر 3 أيام' })
    expect(countdownModel({ daysRemaining: -900 })).toMatchObject({ endDay: -OVERDUE_DAYS, figure: 900 })
  })

  it('no end date, cancelled and expired: words only', () => {
    for (const value of BAD) expect(countdownModel({ daysRemaining: value })).toMatchObject({ state: 'no-end', ruler: false, figure: null, words: 'من غير تاريخ انتهاء' })
    expect(countdownModel({ daysRemaining: 12, status: 'cancelled' })).toMatchObject({ state: 'cancelled', ruler: false, figure: null, words: 'ملغي' })
    expect(countdownModel({ daysRemaining: -4, status: 'expired' })).toMatchObject({ state: 'expired', ruler: false, figure: null, words: 'منتهي' })
  })

  it('an overdue zone sits before today on the same day scale', () => {
    const plain = rulerGeometry(30, { pitch: 8 })
    const zoned = rulerGeometry(30, { pitch: 8, leadDays: 7 })
    if (plain === null || zoned === null) throw new Error('no geometry')
    expect(zoned.width).toBe(plain.width + 56)
    expect(zoned.leadX - zoned.startX).toBe(56)
    expect(dayX(-7, zoned)).toBe(zoned.leadX)
    expect(plain.leadDays).toBe(0)
    expect(plain.leadX).toBe(plain.startX)
  })
})

describe('day ruler: strip marks', () => {
  const geometry = rulerGeometry(30, { pitch: 8, leadDays: 7 })
  if (geometry === null) throw new Error('no geometry')

  it('places the mark on the day and says it in words', () => {
    expect(markModel(23, geometry)).toEqual({ x: dayX(23, geometry), tone: 'normal', words: 'بعد 23 يوم', capped: false })
    expect(markModel(5, geometry)).toEqual({ x: dayX(5, geometry), tone: 'attention', words: 'بعد 5 أيام', capped: false })
    expect(markModel(0, geometry)).toEqual({ x: geometry.startX, tone: 'attention', words: 'اليوم', capped: false })
    expect(markModel(7, geometry).tone).toBe('attention')
    expect(markModel(8, geometry).tone).toBe('normal')
    expect(markModel(5, geometry, 3).tone).toBe('normal')
  })

  it('places an overdue mark by its days late, caps it at the zone edge, and draws none when out of range or without a date', () => {
    expect(markModel(-3, geometry)).toEqual({ x: geometry.startX + 24, tone: 'danger', words: 'متأخر 3 أيام', capped: false })
    expect(markModel(-7, geometry)).toEqual({ x: geometry.leadX, tone: 'danger', words: 'متأخر 7 أيام', capped: false })
    expect(markModel(-40, geometry)).toEqual({ x: geometry.leadX, tone: 'danger', words: 'متأخر 40 يوم', capped: true })
    expect(markModel(-2, geometry).x).not.toBe(markModel(-6, geometry).x)
    const plain = rulerGeometry(30, { pitch: 8 })
    if (plain === null) throw new Error('no geometry')
    expect(markModel(-3, plain)).toMatchObject({ x: plain.startX, capped: false })
    expect(markModel(31, geometry)).toEqual({ x: null, tone: 'normal', words: 'بعد أكتر من 30 يوم', capped: false })
    for (const value of BAD) expect(markModel(value, geometry)).toEqual({ x: null, tone: 'ended', words: 'من غير تاريخ', capped: false })
  })
})
