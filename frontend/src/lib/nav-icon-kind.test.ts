import { describe, expect, it } from 'vitest'
import { navIconKind } from './nav-icon-kind.ts'
import { LOGIN_HREF, PUBLIC_NAV } from './public-nav.ts'
import { MARKETING_PATHS } from './site-routes.ts'

describe('navIconKind', () => {
  it('gives every main navigation link an icon', () => {
    expect(PUBLIC_NAV.filter((link) => navIconKind(link.href) === null).map((link) => link.href)).toEqual([])
  })

  it('maps the main pages and the login link to their own icon', () => {
    expect(navIconKind(MARKETING_PATHS.home)).toBe('home')
    expect(navIconKind(MARKETING_PATHS.systems)).toBe('systems')
    expect(navIconKind(MARKETING_PATHS.plans)).toBe('plans')
    expect(navIconKind(LOGIN_HREF)).toBe('login')
  })

  it('leaves a link with no icon as plain text', () => {
    expect(navIconKind(MARKETING_PATHS.faq)).toBeNull()
    expect(navIconKind('/nowhere')).toBeNull()
  })
})
