import { describe, expect, it } from 'vitest'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { catalogTrial, lowestMonthlyPrice, planRows, priceView, startingPrice, trialActionLabel, trialRange } from './public-plans.ts'
import { periodUnit } from './money.ts'

const stark: PublicProduct = { code: 'stark', name: 'STARK', status: 'available', activities: [{ code: 'shipping', name: 'شحن' }] } as PublicProduct
const caprina: PublicProduct = { code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [] } as PublicProduct

function plan(code: string, amountMinor: number, extra: Partial<PublicPlan> = {}): PublicPlan {
  return {
    code,
    activity: null,
    version: 1,
    price: { amountMinor, currency: 'EGP', billingPeriod: 'monthly' },
    trialDays: 14,
    limits: { users: 5 },
    features: { api_access: false },
    ...extra,
  } as PublicPlan
}

const FORBIDDEN = /null|undefined|NaN|Invalid Date/

describe('catalogTrial and startingPrice', () => {
  it('takes the starting price and the trial length from subscribable systems only', () => {
    const catalog = { products: [stark, caprina], plansByProduct: { stark: [plan('pro', 129900), plan('basic', 49900)], caprina: [plan('x', 100, { trialDays: 90 })] } }
    expect(catalogTrial(catalog)).toEqual({ min: 14, max: 14 })
    // CAPRINA's cheaper plan must not become the starting price.
    expect(startingPrice(catalog.plansByProduct.stark)?.amount).toBe('499')
    expect(startingPrice(catalog.plansByProduct.stark)?.unit).toContain('/ شهر')
  })

  it('returns null when the catalog is missing, empty, damaged, or has no subscribable system', () => {
    expect(catalogTrial(null)).toBeNull()
    expect(catalogTrial(undefined)).toBeNull()
    expect(catalogTrial({ products: [], plansByProduct: {} })).toBeNull()
    expect(catalogTrial({ products: [caprina], plansByProduct: {} })).toBeNull()
    expect(catalogTrial({ products: null as never, plansByProduct: {} })).toBeNull()
    expect(catalogTrial({ products: [stark], plansByProduct: { stark: [plan('basic', Number.NaN, { trialDays: Number.NaN })] } })).toBeNull()
    expect(startingPrice([plan('basic', Number.NaN)])).toBeNull()
  })

  it('shows no starting price when monthly plans use more than one currency, and a range when trials differ', () => {
    const usd = plan('pro', 9900, { trialDays: 7, price: { amountMinor: 9900, currency: 'USD', billingPeriod: 'monthly' } } as Partial<PublicPlan>)
    expect(startingPrice([plan('basic', 49900), usd])).toBeNull()
    expect(catalogTrial({ products: [stark], plansByProduct: { stark: [plan('basic', 49900), usd] } })).toEqual({ min: 7, max: 14 })
  })
})

describe('prices', () => {
  it('splits a price into a numeral and a unit with the real currency and period', () => {
    const view = priceView({ amountMinor: 129900, currency: 'EGP', billingPeriod: 'monthly' })
    expect(view.amount).toBe('1,299')
    expect(view.unit).toMatch(/^ج\.م\.? \/ شهر$/)
    expect(priceView({ amountMinor: 1000000, currency: 'EGP', billingPeriod: 'yearly' }).unit).toContain('/ سنة')
  })

  it('gives a null amount instead of NaN for a damaged price', () => {
    expect(priceView(null)).toEqual({ amount: null, unit: '' })
    expect(priceView(undefined)).toEqual({ amount: null, unit: '' })
    expect(priceView({ amountMinor: Number.NaN, currency: 'EGP', billingPeriod: 'monthly' })).toEqual({ amount: null, unit: '' })
    expect(periodUnit('weekly')).toBe('')
    expect(periodUnit(null)).toBe('')
  })

  it('finds the lowest monthly price only', () => {
    const yearly = plan('y', 100, { price: { amountMinor: 100, currency: 'EGP', billingPeriod: 'yearly' } } as Partial<PublicPlan>)
    expect(lowestMonthlyPrice([plan('a', 900), yearly, plan('b', 700)])?.amountMinor).toBe(700)
    expect(lowestMonthlyPrice([yearly])).toBeNull()
    expect(lowestMonthlyPrice([])).toBeNull()
    expect(startingPrice([plan('a', 49900)])?.amount).toBe('499')
    expect(startingPrice([])).toBeNull()
  })

  it('reads the trial range and labels the trial action from real days', () => {
    expect(trialRange([plan('a', 1), plan('b', 1, { trialDays: 7 }), plan('c', 1, { trialDays: 0 })])).toEqual({ min: 7, max: 14 })
    expect(trialRange([plan('c', 1, { trialDays: 0 })])).toBeNull()
    expect(trialActionLabel(14)).toBe('ابدأ تجربة 14 يوم')
  })
})

describe('planRows', () => {
  it('writes limits and features as words and numbers, never as icons', () => {
    const rows = planRows({ limits: { users: 25, shipments_per_month: null }, features: { api_access: true, reports: false } } as never)
    expect(rows.map((row) => row.value.text)).toEqual(['25', 'من غير حد أقصى', 'متاحة', 'غير متاحة'])
    expect(rows.map((row) => row.value.kind)).toEqual(['count', 'words', 'words', 'words'])
    expect(rows.map((row) => row.off)).toEqual([false, false, false, true])
  })

  it('survives missing or damaged maps', () => {
    expect(planRows({ limits: null, features: undefined } as never)).toEqual([])
    const rows = planRows({ limits: { users: Number.NaN }, features: {} } as never)
    expect(rows[0]?.value).toEqual({ kind: 'words', text: 'غير محدد' })
    expect(JSON.stringify(rows)).not.toMatch(FORBIDDEN)
  })
})
