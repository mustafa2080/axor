import { readFileSync } from 'node:fs'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { accountRouteOf, anonymousRedirect } from './routes.ts'
import { MARKETING_PATHS, STATIC_MARKETING_ROUTES, appHref, legacyRedirect, marketingUrlOfHash, matchMarketingPath, pathOf, searchOf, systemPath } from './site-routes.ts'

describe('matchMarketingPath', () => {
  it('knows every fixed public page by its path', () => {
    for (const route of STATIC_MARKETING_ROUTES) expect(matchMarketingPath(MARKETING_PATHS[route])).toEqual({ route, code: null })
    expect(Object.values(MARKETING_PATHS).sort()).toEqual(['/', '/contact', '/faq', '/plans', '/privacy', '/systems', '/terms', '/trial', '/world', '/world/ai', '/world/business', '/world/business/logistics', '/world/business/owner', '/world/future', '/world/innovation', '/world/vision'])
  })

  it('reads the system code from /systems/<code>', () => {
    expect(matchMarketingPath('/systems/stark')).toEqual({ route: 'system', code: 'stark' })
    expect(matchMarketingPath(systemPath('a-b_1'))).toEqual({ route: 'system', code: 'a-b_1' })
  })

  it('accepts a trailing slash', () => {
    expect(matchMarketingPath('/plans/')).toEqual({ route: 'plans', code: null })
    expect(matchMarketingPath('/systems/stark/')).toEqual({ route: 'system', code: 'stark' })
  })

  it('answers null (a 404) for anything else, including private and look-alike paths', () => {
    for (const path of ['/app', '/login', '/overview', '/tenants', '/plans-x', '/plans/extra', '/systems/a/b', '/systems/UPPER', '/systems/-x', '/systems/%3Cscript%3E', '/constructor', '/__proto__', '/index.html', '']) {
      expect(matchMarketingPath(path), path).toEqual(path === '' ? { route: 'home', code: null } : null)
    }
  })
})

describe('pathOf / searchOf', () => {
  it('split an address', () => {
    expect(pathOf('/plans?product=x#y')).toBe('/plans')
    expect(searchOf('/plans?product=x#y')).toBe('?product=x')
    expect(searchOf('/plans')).toBe('')
    expect(pathOf('/app#/login')).toBe('/app')
  })
})

describe('old hash links (ADR-0055)', () => {
  it('maps an old public hash to its path, keeping the filters', () => {
    expect(marketingUrlOfHash('#/')).toBe('/')
    expect(marketingUrlOfHash('#/plans')).toBe('/plans')
    expect(marketingUrlOfHash('#/plans?product=stark&view=cards')).toBe('/plans?product=stark&view=cards')
    expect(marketingUrlOfHash('#/system?code=stark')).toBe('/systems/stark')
    expect(marketingUrlOfHash('#/system?code=stark&activity=courier')).toBe('/systems/stark?activity=courier')
    expect(marketingUrlOfHash('#/system')).toBe('/systems')
    expect(marketingUrlOfHash('#/system?code=<x>')).toBe('/systems')
    expect(marketingUrlOfHash('#/faq')).toBe('/faq')
  })

  it('is null for application routes and unknown hashes', () => {
    for (const hash of ['#/login', '#/register?product=a&plan=b', '#/overview', '#/members', '#/no-such-page', '#/constructor']) {
      expect(marketingUrlOfHash(hash), hash).toBeNull()
    }
  })

  it('redirects old links on the home page: public pages to their path, everything else into /app with the hash intact', () => {
    expect(legacyRedirect('/', '#/faq')).toBe('/faq')
    expect(legacyRedirect('/', '#/system?code=stark')).toBe('/systems/stark')
    expect(legacyRedirect('/', '#/login')).toBe('/app#/login')
    expect(legacyRedirect('/', '#/reset-password?token=abc')).toBe('/app#/reset-password?token=abc')
    expect(legacyRedirect('/', '#/verify-email?token=abc')).toBe('/app#/verify-email?token=abc')
    expect(legacyRedirect('/', '#/tenants')).toBe('/app#/tenants')
    // `#/plans` meant two pages (public plans, staff plans): the application decides.
    expect(legacyRedirect('/', '#/plans?product=stark')).toBe('/app#/plans?product=stark')
    expect(legacyRedirect('/', '#/no-such-page')).toBe('/app#/no-such-page')
  })

  it('leaves the home page itself and every other page alone', () => {
    for (const hash of ['', '#', '#/', '#home-faq']) expect(legacyRedirect('/', hash), hash).toBeNull()
    expect(legacyRedirect('/plans', '#/login')).toBeNull()
    expect(legacyRedirect('/app', '#/login')).toBeNull()
  })

  it('public/legacy-links.js applies the same rule before first paint for application links', () => {
    const source = readFileSync(path.resolve(import.meta.dirname, '../../public/legacy-links.js'), 'utf8')
    const run = (pathname: string, hash: string): string | null => {
      let target: string | null = null
      runInNewContext(source, { window: { location: { pathname, hash, replace: (url: string) => (target = url) } } })
      return target
    }
    const hashes = ['', '#', '#/', '#/login', '#/register?product=a&plan=b', '#/reset-password?token=abc', '#/plans', '#/plans?view=cards', '#/overview', '#/faq', '#/system?code=stark', '#/systems', '#/trial', '#/contact', '#/terms', '#/privacy', '#/no-such-page', '#home-faq']
    for (const pathname of ['/', '/plans', '/app']) {
      for (const hash of hashes) {
        const expected = legacyRedirect(pathname, hash)
        // The script only handles what goes to the application; public pages are redirected by the site code.
        expect(run(pathname, hash), `${pathname}${hash}`).toBe(expected !== null && expected.startsWith('/app#') ? expected : null)
      }
    }
  })
})

describe('a visitor inside the application (/app)', () => {
  it('opens the sign-in page when there is no hash', () => {
    expect(anonymousRedirect('')).toBe('#/login')
    expect(anonymousRedirect('#')).toBe('#/login')
  })

  it('is sent to the real path for a public page', () => {
    expect(anonymousRedirect('#/')).toBe('/')
    expect(anonymousRedirect('#/plans?view=cards')).toBe('/plans?view=cards')
    expect(anonymousRedirect('#/system?code=stark')).toBe('/systems/stark')
  })

  it('stays on account pages and on unknown routes (404)', () => {
    for (const hash of ['#/login', '#/register?product=a&plan=b', '#/forgot-password', '#/reset-password?token=x', '#/verify-email?token=x', '#/overview', '#/no-such-page']) {
      expect(anonymousRedirect(hash), hash).toBeNull()
    }
  })

  it('knows the five account pages and nothing else', () => {
    expect(accountRouteOf('#/login')).toBe('login')
    expect(accountRouteOf('#/register?product=a')).toBe('register')
    expect(accountRouteOf('#/plans')).toBeNull()
    expect(accountRouteOf('#/constructor')).toBeNull()
    expect(appHref('#/login')).toBe('/app#/login')
  })
})
