import { describe, expect, it } from 'vitest'
import { SEARCH_MAX, searchQuery, seatProgress, seatUsageText, seatsFull } from './list-tools.ts'

describe('searchQuery', () => {
  it('sends nothing for an empty or blank input', () => {
    expect(searchQuery('')).toBeNull()
    expect(searchQuery('   ')).toBeNull()
  })

  it('trims and collapses spaces', () => {
    expect(searchQuery('  النيل   للشحن ')).toBe('النيل للشحن')
  })

  it('never exceeds the server limit', () => {
    expect(searchQuery('ا'.repeat(250))).toHaveLength(SEARCH_MAX)
  })
})

describe('seat usage', () => {
  it('describes a capped plan', () => {
    expect(seatUsageText({ used: 3, limit: 10 })).toBe('المقاعد المستخدمة: 3 من 10')
    expect(seatProgress({ used: 3, limit: 10 })).toEqual({ value: 3, max: 10 })
    expect(seatsFull({ used: 3, limit: 10 })).toBe(false)
  })

  it('describes a plan without a cap and shows no bar', () => {
    expect(seatUsageText({ used: 4, limit: null })).toBe('المقاعد المستخدمة: 4 (من غير حد)')
    expect(seatProgress({ used: 4, limit: null })).toBeNull()
    expect(seatsFull({ used: 4, limit: null })).toBe(false)
  })

  it('keeps the bar inside its range when usage passes the limit', () => {
    expect(seatProgress({ used: 12, limit: 10 })).toEqual({ value: 10, max: 10 })
    expect(seatsFull({ used: 12, limit: 10 })).toBe(true)
    expect(seatsFull({ used: 10, limit: 10 })).toBe(true)
  })

  it('survives odd numbers from the server', () => {
    expect(seatUsageText({ used: -2, limit: 5 })).toBe('المقاعد المستخدمة: 0 من 5')
    expect(seatProgress({ used: 1, limit: 0 })).toBeNull()
    expect(seatProgress({ used: Number.NaN, limit: 5 })).toEqual({ value: 0, max: 5 })
  })
})
