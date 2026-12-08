import { describe, expect, it } from 'vitest'
import { fieldErrorText, figureText, pagerRange } from './ui-text.ts'

describe('figureText', () => {
  it('formats a number with Latin digits and grouping', () => {
    expect(figureText(20014)).toBe('20,014')
    expect(figureText(0)).toBe('0')
    // ar-EG puts a left-to-right mark before the minus sign so it stays on the left of the digits.
    expect(figureText(-3)).toMatch(/^\u200e?-3$/)
  })

  it('passes a ready text through, trimmed', () => {
    expect(figureText(' 1,500 ')).toBe('1,500')
  })

  it('returns null, never «NaN»/«null»/«undefined», for a missing or broken value', () => {
    for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '', '  ', 'null', 'undefined', 'NaN', 'Invalid Date', '—', {}, [], true]) {
      expect(figureText(value)).toBeNull()
    }
  })
})

describe('fieldErrorText', () => {
  it('always starts with «خطأ:», once', () => {
    expect(fieldErrorText('اكتب بريد إلكتروني صحيح.')).toBe('خطأ: اكتب بريد إلكتروني صحيح.')
    expect(fieldErrorText(' خطأ: الاسم مطلوب. ')).toBe('خطأ: الاسم مطلوب.')
  })
})

describe('pagerRange', () => {
  it('prints the range and the total', () => {
    expect(pagerRange(1, 20, 20014)).toEqual({ range: '1–20', total: '20,014' })
    expect(pagerRange(21, 40)).toEqual({ range: '21–40', total: null })
    expect(pagerRange(0, 0, 0)).toEqual({ range: '0–0', total: '0' })
  })

  it('prints nothing for a broken range, and drops only a broken total', () => {
    for (const [from, to] of [[null, 20], [1, undefined], [Number.NaN, 5], [5, 1], [-1, 5], ['1', '20']] as const) {
      expect(pagerRange(from, to, 100)).toBeNull()
    }
    expect(pagerRange(1, 20, Number.NaN)).toEqual({ range: '1–20', total: null })
    expect(pagerRange(1, 20, null)).toEqual({ range: '1–20', total: null })
  })
})
