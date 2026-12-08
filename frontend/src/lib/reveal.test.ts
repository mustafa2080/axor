import { describe, expect, it } from 'vitest'
import { initReveal, isBelowFirstViewport, partitionForReveal, shouldArmReveal } from './reveal.ts'

describe('reveal', () => {
  it('بيتسلّح بس مع دعم المراقبة ومن غير تقليل الحركة', () => {
    expect(shouldArmReveal({ reducedMotion: false, hasObserver: true })).toBe(true)
    expect(shouldArmReveal({ reducedMotion: true, hasObserver: true })).toBe(false)
    expect(shouldArmReveal({ reducedMotion: false, hasObserver: false })).toBe(false)
    expect(shouldArmReveal({ reducedMotion: true, hasObserver: false })).toBe(false)
  })

  it('العنصر تحت أول شاشة لو حافته العليا عند آخر الشاشة أو بعدها', () => {
    expect(isBelowFirstViewport(900, 900)).toBe(true)
    expect(isBelowFirstViewport(1500, 900)).toBe(true)
    expect(isBelowFirstViewport(899.5, 900)).toBe(false)
    expect(isBelowFirstViewport(0, 900)).toBe(false)
    expect(isBelowFirstViewport(-300, 900)).toBe(false)
  })

  it('قيم غير صالحة = العنصر يفضل ظاهر', () => {
    expect(isBelowFirstViewport(Number.NaN, 900)).toBe(false)
    expect(isBelowFirstViewport(1200, 0)).toBe(false)
    expect(isBelowFirstViewport(1200, Number.NaN)).toBe(false)
    expect(isBelowFirstViewport(Number.POSITIVE_INFINITY, 900)).toBe(false)
  })

  it('بيقسم العناصر: اللي في أول شاشة ظاهر، واللي تحتها مستني', () => {
    const items = [
      { item: 'hero', top: 0 },
      { item: 'systems', top: 640 },
      { item: 'why', top: 900 },
      { item: 'faq', top: 2400 },
    ]
    expect(partitionForReveal(items, 900)).toEqual({ pending: ['why', 'faq'], visible: ['hero', 'systems'] })
    expect(partitionForReveal([], 900)).toEqual({ pending: [], visible: [] })
  })

  it('من غير متصفح ما بيعملش حاجة وبيرجّع دالة تنضيف آمنة', () => {
    const cleanup = initReveal()
    expect(typeof cleanup).toBe('function')
    expect(() => cleanup()).not.toThrow()
  })
})
