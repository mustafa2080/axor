import { describe, expect, it } from 'vitest'
import { NOUNS, countFigure, countList, countPhrase, countUnit } from './plural.ts'

describe('countPhrase', () => {
  it('follows 1 / 2 / 3-10 / 11+', () => {
    expect(countPhrase(1, NOUNS.subscription)).toBe('اشتراك واحد')
    expect(countPhrase(2, NOUNS.subscription)).toBe('اشتراكين')
    expect(countPhrase(3, NOUNS.subscription)).toBe('3 اشتراكات')
    expect(countPhrase(5, NOUNS.subscription)).toBe('5 اشتراكات')
    expect(countPhrase(10, NOUNS.subscription)).toBe('10 اشتراكات')
    expect(countPhrase(11, NOUNS.subscription)).toBe('11 اشتراك')
    expect(countPhrase(0, NOUNS.subscription)).toBe('0 اشتراك')
  })
  it('agrees with feminine nouns at one', () => {
    expect(countPhrase(1, NOUNS.trial)).toBe('تجربة واحدة')
    expect(countPhrase(2, NOUNS.trial)).toBe('تجربتين')
    expect(countPhrase(4, NOUNS.trial)).toBe('4 تجارب')
    expect(countPhrase(4, NOUNS.result)).toBe('4 نتائج')
    expect(countPhrase(2, NOUNS.instance)).toBe('نسختين')
    expect(countPhrase(38, NOUNS.company)).toBe('38 شركة')
  })
  it('covers every noun in the table with all four forms', () => {
    for (const item of Object.values(NOUNS)) {
      expect(countPhrase(1, item)).toMatch(/ واحدة?$/)
      expect(countPhrase(2, item)).toBe(item.two)
      expect(countPhrase(7, item)).toBe(`7 ${item.few}`)
      expect(countPhrase(25, item)).toBe(`25 ${item.one}`)
    }
  })
  it('uses Latin digits with separators and a tail', () => {
    expect(countPhrase(1200, NOUNS.shipment, 'في الشهر')).toBe('1,200 شحنة في الشهر')
    expect(countPhrase(2, NOUNS.day, 'تجربة')).toBe('يومين تجربة')
  })
  it('never prints NaN, null or undefined', () => {
    for (const bad of [Number.NaN, Infinity, null, undefined, '5']) {
      expect(countPhrase(bad, NOUNS.day)).toBe('غير محدد')
    }
  })
})

describe('countUnit / countFigure / countList', () => {
  it('gives the unit that matches a separately drawn numeral', () => {
    expect(countUnit(5, NOUNS.day)).toBe('أيام')
    expect(countUnit(14, NOUNS.day)).toBe('يوم')
    expect(countUnit(0, NOUNS.day)).toBe('يوم')
  })
  it('turns 1 and 2 into words so no numeral sits beside a dual', () => {
    expect(countFigure(2, NOUNS.day)).toEqual({ value: 'يومين', unit: undefined, words: true })
    expect(countFigure(1, NOUNS.day)).toEqual({ value: 'يوم واحد', unit: undefined, words: true })
    expect(countFigure(5, NOUNS.day)).toEqual({ value: 5, unit: 'أيام', words: false })
    expect(countFigure(14, NOUNS.day)).toEqual({ value: 14, unit: 'يوم', words: false })
    expect(countFigure(Number.NaN, NOUNS.day)).toEqual({ value: null, unit: undefined, words: false })
  })
  it('joins a list of counts under one unit', () => {
    expect(countList([14, 7], NOUNS.day)).toBe('14 و7 أيام')
    expect(countList([14, 7, 1], NOUNS.day)).toBe('14 يوم و7 أيام ويوم واحد')
    expect(countList([7, 2], NOUNS.day)).toBe('7 أيام ويومين')
    expect(countList([3], NOUNS.day)).toBe('3 أيام')
    expect(countList([], NOUNS.day)).toBe('غير محدد')
  })
})
