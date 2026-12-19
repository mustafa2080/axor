import { describe, expect, it } from 'vitest'
import { KNOWN_FEATURE_CODES, featureLabel, formatCount, humanizeCode, limitPhrase, limitTitle, planName } from './plan-labels.ts'

describe('plan labels', () => {
  it('names known plan codes in Arabic and keeps unknown codes readable', () => {
    expect(planName('basic')).toEqual({ text: 'الأساسية', translated: true })
    expect(planName('PRO')).toEqual({ text: 'الاحترافية', translated: true })
    expect(planName('gold_2026')).toEqual({ text: 'باقة خاصة', translated: false })
  })

  it('never resolves an inherited object key as a label', () => {
    expect(planName('constructor')).toEqual({ text: 'باقة خاصة', translated: false })
    expect(featureLabel('toString').translated).toBe(false)
    expect(limitTitle('__proto__').translated).toBe(false)
  })

  it('labels features and limit titles', () => {
    expect(featureLabel('api_access').text).toBe('ربط عن طريق API')
    expect(featureLabel('route_planning')).toEqual({ text: 'Route planning', translated: false })
    expect(limitTitle('shipments_per_month').text).toBe('الشحنات في الشهر')
  })

  it('names every shipping-system module a plan can open (ADR-0059)', () => {
    expect(featureLabel('module_reps')).toEqual({ text: 'قسم المناديب', translated: true })
    const modules = KNOWN_FEATURE_CODES.filter((code) => code.startsWith('module_'))
    expect(modules).toHaveLength(9)
    for (const code of modules) expect(featureLabel(code).translated).toBe(true)
  })

  it('writes a limit as a phrase', () => {
    expect(limitPhrase('users', 25).text).toBe('25 مستخدم')
    expect(limitPhrase('shipments_per_month', 12000).text).toBe('12,000 شحنة في الشهر')
    expect(limitPhrase('users', null).text).toBe('المستخدمين: من غير حد أقصى')
    expect(limitPhrase('users', undefined).text).toBe('المستخدمين: من غير حد أقصى')
    expect(limitPhrase('route_stops', 40)).toEqual({ text: 'Route stops: 40', translated: false })
  })

  it('never prints NaN or Infinity for a broken number', () => {
    expect(formatCount(Number.NaN)).toBeNull()
    expect(formatCount(Number.POSITIVE_INFINITY)).toBeNull()
    expect(limitPhrase('users', Number.NaN).text).toBe('المستخدمين: غير محدد')
  })

  it('humanizes codes', () => {
    expect(humanizeCode('api_access')).toBe('Api access')
    expect(humanizeCode('___')).toBe('___')
  })
})
