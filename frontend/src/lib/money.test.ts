import { describe, expect, it } from 'vitest'
import {
  MAX_PRICE_MINOR,
  currencyExponent,
  formatMoney,
  formatPrice,
  periodUnit,
  minorToMajorString,
  parseMajorToMinor,
} from './money.ts'

describe('parseMajorToMinor', () => {
  it('converts without float error', () => {
    expect(parseMajorToMinor('19.99', 2)).toBe(1999)
    expect(parseMajorToMinor('0.29', 2)).toBe(29)
    expect(parseMajorToMinor('1.1', 2)).toBe(110)
    expect(parseMajorToMinor('250', 2)).toBe(25000)
    expect(parseMajorToMinor('0', 2)).toBe(0)
  })

  it('accepts Arabic-Indic digits and the Arabic decimal separator', () => {
    expect(parseMajorToMinor('١٩٩٫٥', 2)).toBe(19950)
  })

  it('rejects too many decimals, junk and negatives', () => {
    expect(parseMajorToMinor('1.999', 2)).toBeNull()
    expect(parseMajorToMinor('5.5', 0)).toBeNull()
    expect(parseMajorToMinor('abc', 2)).toBeNull()
    expect(parseMajorToMinor('-5', 2)).toBeNull()
    expect(parseMajorToMinor('', 2)).toBeNull()
    expect(parseMajorToMinor('1e3', 2)).toBeNull()
    expect(parseMajorToMinor('5.', 2)).toBeNull()
  })

  it('rejects amounts above the API maximum', () => {
    expect(parseMajorToMinor(String(MAX_PRICE_MINOR / 100), 2)).toBe(MAX_PRICE_MINOR)
    expect(parseMajorToMinor(String(MAX_PRICE_MINOR / 100 + 1), 2)).toBeNull()
  })
})

describe('minorToMajorString', () => {
  it('round-trips with parseMajorToMinor', () => {
    for (const minor of [0, 5, 99, 100, 1999, 25000, 123456789]) {
      expect(parseMajorToMinor(minorToMajorString(minor, 2), 2)).toBe(minor)
    }
    expect(minorToMajorString(5, 2)).toBe('0.05')
    expect(minorToMajorString(7, 0)).toBe('7')
    expect(minorToMajorString(1234, 3)).toBe('1.234')
  })
})

describe('currencyExponent', () => {
  it('knows common currencies', () => {
    expect(currencyExponent('EGP')).toBe(2)
    expect(currencyExponent('JPY')).toBe(0)
    expect(currencyExponent('KWD')).toBe(3)
  })
})

// Regression: السعر كان بيظهر بأرقام هندية (١٠٠٫٠٠) وباقي الصفحة (التواريخ والأيام والحدود) لاتينية.
describe('formatMoney: the one money format', () => {
  it('writes amount, currency and period one way', () => {
    expect(formatMoney(129_900, 'EGP', 'monthly')).toBe('1,299 ج.م. / شهر')
    expect(formatMoney(49_900, 'EGP', 'yearly')).toBe('499 ج.م. / سنة')
    expect(formatMoney(129_900, 'EGP')).toBe('1,299 ج.م.')
    expect(formatPrice(129_900, 'EGP')).toBe('1,299 ج.م.')
  })
  it('keeps decimals only when they are not zero', () => {
    expect(formatMoney(19_950, 'EGP')).toBe('199.50 ج.م.')
    expect(formatMoney(0, 'EGP')).toBe('0 ج.م.')
    expect(formatMoney(700, 'JPY')).toContain('700')
  })
  it('uses the currency it is given and never invents one', () => {
    expect(formatMoney(49_900, '')).toBe('499.00')
    expect(formatMoney(49_900, null as unknown as string)).toBe('499.00')
    expect(formatMoney(10_000, 'USD')).not.toContain('ج.م')
  })
  it('has no hidden direction marks and no Arabic-Indic digits', () => {
    const text = formatMoney(129_900, 'EGP', 'monthly')
    expect(text).not.toMatch(/[\u200e\u200f\u061c]/)
    expect(text).not.toMatch(/[٠-٩]/)
  })
  it('shows a dash instead of NaN or null, and skips an unknown period', () => {
    for (const bad of [null, undefined, Number.NaN, 1.5, '100'] as unknown as number[]) {
      expect(formatMoney(bad, 'EGP', 'monthly')).toBe('—')
    }
    expect(formatMoney(100_00, 'EGP', 'weekly')).toBe('100 ج.م.')
    expect(periodUnit(null)).toBe('')
  })
})

describe('priceParts', () => {
  it('splits amount and currency and drops zero fractions', async () => {
    const { priceParts } = await import('./money.ts')
    expect(priceParts(49_900, 'EGP').amount).toBe('499')
    expect(priceParts(129_900, 'EGP').amount).toBe('1,299')
    expect(priceParts(49_950, 'EGP').amount).toBe('499.50')
    expect(priceParts(49_900, 'EGP').currency).not.toBe('')
    expect(priceParts(0, 'EGP').amount).toBe('0')
  })
  it('never shows NaN or null', async () => {
    const { priceParts } = await import('./money.ts')
    for (const bad of [null, undefined, Number.NaN] as unknown as number[]) {
      expect(priceParts(bad, 'EGP')).toEqual({ amount: '—', currency: '' })
    }
    expect(priceParts(100, null as unknown as string)).toEqual({ amount: '1.00', currency: '' })
  })
})

describe('sharedMoneyUnit: the unit goes in the column header only when every row shares it', () => {
  it('returns the one unit, or null when rows differ or nothing is priced', async () => {
    const { sharedMoneyUnit } = await import('./money.ts')
    const monthly = { priceMinor: 49_900, currency: 'EGP', billingPeriod: 'monthly' }
    expect(sharedMoneyUnit([monthly, null, { ...monthly, priceMinor: 129_900 }])).toBe('ج.م. / شهر')
    expect(sharedMoneyUnit([monthly, { ...monthly, billingPeriod: 'yearly' }])).toBeNull()
    expect(sharedMoneyUnit([monthly, { ...monthly, currency: 'USD' }])).toBeNull()
    expect(sharedMoneyUnit([null, undefined])).toBeNull()
    expect(sharedMoneyUnit([{ priceMinor: Number.NaN, currency: 'EGP' }])).toBeNull()
  })
})
