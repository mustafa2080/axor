import { describe, expect, it } from 'vitest'
import { pageVariantOf } from './page-variant.ts'
import { MARKETING_PATHS, STATIC_MARKETING_ROUTES } from './site-routes.ts'

describe('pageVariantOf', () => {
  it('كل صفحة عامة ليها مجسّم 3D، والرئيسية ليها مشهدها الخاص', () => {
    for (const route of STATIC_MARKETING_ROUTES) {
      if (route === 'home') expect(pageVariantOf(MARKETING_PATHS[route])).toBeNull()
      else expect([null, 'lost'], route).not.toContain(pageVariantOf(MARKETING_PATHS[route]))
    }
  })

  it('كل صفحة بمجسّم مختلف، والشروط والخصوصية بنفس الدرع', () => {
    const variants = STATIC_MARKETING_ROUTES.filter((route) => route !== 'home' && route !== 'privacy').map((route) => pageVariantOf(MARKETING_PATHS[route]))
    expect(new Set(variants).size).toBe(variants.length)
    expect(pageVariantOf(MARKETING_PATHS.privacy)).toBe(pageVariantOf(MARKETING_PATHS.terms))
  })

  it('عنوان مش معروف بمجسّم صفحة 404', () => {
    for (const address of ['/nope', '/app#/nope', '']) expect(pageVariantOf(address)).toBe('lost')
  })
})
