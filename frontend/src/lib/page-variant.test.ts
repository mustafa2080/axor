import { describe, expect, it } from 'vitest'
import { pageVariantOf } from './page-variant.ts'
import { MARKETING_PATHS, STATIC_MARKETING_ROUTES } from './site-routes.ts'

describe('pageVariantOf', () => {
  it('كل صفحة عالم والأنظمة والباقات ليها مجسّم مميّز', () => {
    const worlds = STATIC_MARKETING_ROUTES.filter((route) => MARKETING_PATHS[route].startsWith('/world'))
    expect(worlds.length).toBe(8)
    for (const route of [...worlds, 'systems', 'plans'] as const) expect(pageVariantOf(MARKETING_PATHS[route])).not.toBeNull()
  })

  it('كل صفحة بمجسّم مختلف عن التانية', () => {
    const routes = STATIC_MARKETING_ROUTES.filter((route) => pageVariantOf(MARKETING_PATHS[route]) !== null)
    const variants = routes.map((route) => pageVariantOf(MARKETING_PATHS[route]))
    expect(new Set(variants).size).toBe(variants.length)
  })

  it('الرئيسية وصفحات القراية والنماذج من غير خلفية صفحة', () => {
    for (const address of ['/', '/faq', '/contact', '/terms', '/privacy', '/trial', '/nope']) expect(pageVariantOf(address)).toBeNull()
  })
})
