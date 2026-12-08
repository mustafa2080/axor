import { describe, expect, it } from 'vitest'
import { LOGIN_HREF, PUBLIC_ACCOUNT_LINKS, PUBLIC_INFO_LINKS, PUBLIC_NAV, currentSiteAddress, isCurrentPublicLink } from './public-nav.ts'
import { accountRouteOf } from './routes.ts'
import { APP_PATH, matchMarketingPath } from './site-routes.ts'

describe('currentSiteAddress / isCurrentPublicLink', () => {
  it('marks the home link only on the home page', () => {
    expect(isCurrentPublicLink('/', currentSiteAddress('/', ''))).toBe(true)
    expect(isCurrentPublicLink('/', currentSiteAddress('/plans', ''))).toBe(false)
  })

  it('matches a public page by its path, with or without a trailing slash', () => {
    expect(isCurrentPublicLink('/plans', currentSiteAddress('/plans', ''))).toBe(true)
    expect(isCurrentPublicLink('/plans', currentSiteAddress('/plans/', ''))).toBe(true)
    expect(isCurrentPublicLink('/plans', currentSiteAddress('/faq', ''))).toBe(false)
  })

  it('lights «الأنظمة» on a system page', () => {
    expect(isCurrentPublicLink('/systems', currentSiteAddress('/systems/stark', ''))).toBe(true)
    expect(isCurrentPublicLink('/', currentSiteAddress('/systems/stark', ''))).toBe(false)
  })

  it('matches an application page by its hash route, ignoring the query string', () => {
    expect(isCurrentPublicLink(LOGIN_HREF, currentSiteAddress(APP_PATH, '#/login'))).toBe(true)
    expect(isCurrentPublicLink('/app#/register', currentSiteAddress(APP_PATH, '#/register?product=a&plan=b'))).toBe(true)
    expect(isCurrentPublicLink(LOGIN_HREF, currentSiteAddress(APP_PATH, '#/register'))).toBe(false)
    // The application's own `#/plans` (staff plans, or the old public link) is not the public plans page.
    expect(isCurrentPublicLink('/plans', currentSiteAddress(APP_PATH, '#/plans'))).toBe(false)
  })

  it('does not treat a longer or unknown path as a match', () => {
    expect(isCurrentPublicLink('/plans', currentSiteAddress('/plans-evil', ''))).toBe(false)
    expect(isCurrentPublicLink('/', currentSiteAddress('/no-such-page', ''))).toBe(false)
  })
})

describe('public links', () => {
  const all = [...PUBLIC_NAV, ...PUBLIC_INFO_LINKS, ...PUBLIC_ACCOUNT_LINKS]

  it('only point at pages that exist, so a link can never lead to a 404', () => {
    for (const link of [...PUBLIC_NAV, ...PUBLIC_INFO_LINKS]) expect(matchMarketingPath(link.href), link.href).not.toBeNull()
    for (const link of PUBLIC_ACCOUNT_LINKS) {
      expect(link.href.startsWith(`${APP_PATH}#/`), link.href).toBe(true)
      expect(accountRouteOf(link.href.slice(APP_PATH.length)), link.href).not.toBeNull()
    }
  })

  it('are real addresses a crawler can follow: a path for a public page, never a bare hash', () => {
    for (const link of all) expect(link.href.startsWith('/'), link.href).toBe(true)
    for (const link of [...PUBLIC_NAV, ...PUBLIC_INFO_LINKS]) expect(link.href).not.toContain('#')
  })

  it('has unique hrefs and non-empty labels', () => {
    expect(new Set(all.map((link) => link.href)).size).toBe(all.length)
    for (const link of all) expect(link.label.trim()).not.toBe('')
  })

  it('lists the four information pages in the footer', () => {
    const hrefs = PUBLIC_INFO_LINKS.map((link) => link.href)
    for (const href of ['/faq', '/contact', '/terms', '/privacy']) expect(hrefs).toContain(href)
  })
})
