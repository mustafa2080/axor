import { describe, expect, it } from 'vitest'
import { hashPath, isEmailLinkHash, isKnownCompanyHash, isKnownPlatformHash, isKnownPublicHash, needsSignIn, publicRouteOf } from './routes.ts'

describe('needsSignIn', () => {
  it('is true for the screens of both panels only: public addresses and unknown ones keep their own page', () => {
    for (const hash of ['#/members', '#/profile?tab=1', '#/tenants', '#/staff', '#/overview']) expect(needsSignIn(hash), hash).toBe(true)
    for (const hash of ['', '#/', '#/login', '#/plans', '#/reset-password?token=x', '#/nothing-here', '#/__proto__']) expect(needsSignIn(hash), hash).toBe(false)
  })
})

describe('publicRouteOf', () => {
  it('shows the home page for the empty hash, # and #/', () => {
    for (const hash of ['', '#', '#/']) expect(publicRouteOf(hash), hash).toBe('home')
  })

  it('maps each public page, ignoring the query string', () => {
    expect(publicRouteOf('#/login')).toBe('login')
    expect(publicRouteOf('#/plans')).toBe('plans')
    expect(publicRouteOf('#/register')).toBe('register')
    expect(publicRouteOf('#/register?product=a&plan=b')).toBe('register')
  })

  it('maps the catalog pages, taking the system code from the query', () => {
    expect(publicRouteOf('#/systems')).toBe('systems')
    expect(publicRouteOf('#/system?code=sys')).toBe('system')
    expect(publicRouteOf('#/system?code=sys&activity=retail')).toBe('system')
    expect(publicRouteOf('#/trial')).toBe('trial')
    expect(publicRouteOf('#/plans?product=sys&view=compare')).toBe('plans')
  })

  it('maps the information pages (ADR-0028)', () => {
    expect(publicRouteOf('#/faq')).toBe('faq')
    expect(publicRouteOf('#/contact')).toBe('contact')
    expect(publicRouteOf('#/terms')).toBe('terms')
    expect(publicRouteOf('#/privacy')).toBe('privacy')
    expect(publicRouteOf('#/faq?from=footer')).toBe('faq')
  })

  it('does not read inherited object keys as routes', () => {
    for (const hash of ['#/constructor', '#/__proto__', '#/toString']) expect(publicRouteOf(hash), hash).toBe('home')
  })
})

describe('hashPath', () => {
  it('drops the query string', () => {
    expect(hashPath('#/register?product=demo-sub&plan=demo-trial')).toBe('#/register')
    expect(hashPath('#/start?trial=failed')).toBe('#/start')
    expect(hashPath('#/plans')).toBe('#/plans')
    expect(hashPath('')).toBe('')
  })
})

describe('isKnownPublicHash', () => {
  it('accepts home and the public pages, with or without a query', () => {
    for (const hash of ['', '#', '#/', '#/login', '#/register', '#/plans', '#/register?product=a&plan=b', '#/systems', '#/system?code=a', '#/trial', '#/plans?view=compare']) {
      expect(isKnownPublicHash(hash), hash).toBe(true)
    }
  })

  it('accepts the four information pages, with or without a query', () => {
    for (const hash of ['#/faq', '#/contact', '#/terms', '#/privacy', '#/faq?from=footer']) {
      expect(isKnownPublicHash(hash), hash).toBe(true)
    }
  })

  it('does not accept look-alike or deeper links', () => {
    for (const hash of ['#/faqs', '#/FAQ', '#/faq/x', '#/contact-us', '#/system/sys', '#/systems/x']) {
      expect(isKnownPublicHash(hash), hash).toBe(false)
    }
  })

  it('rejects unknown links and links that belong to signed-in areas', () => {
    for (const hash of ['#/nope', '#/start', '#/members', '#/tenants', '#/products', '#/subscriptions', '#/login/extra', '#/Login', '#//']) {
      expect(isKnownPublicHash(hash), hash).toBe(false)
    }
  })
})

describe('isKnownCompanyHash', () => {
  it('accepts the company area, home, and public links (old marketing links are not 404)', () => {
    for (const hash of ['#/', '#/start', '#/members', '#/activity', '#/start?trial=failed', '#/plans', '#/login', '#/register']) {
      expect(isKnownCompanyHash(hash), hash).toBe(true)
    }
  })

  it('rejects platform-only and unknown links', () => {
    for (const hash of ['#/products', '#/subscriptions', '#/tenants', '#/audit', '#/site', '#/overview', '#/admin', '#/start/x']) {
      expect(isKnownCompanyHash(hash), hash).toBe(false)
    }
  })
})

describe('isKnownPlatformHash', () => {
  it('accepts the platform area, home, and public links', () => {
    for (const hash of ['#/', '#/products', '#/plans', '#/subscriptions', '#/tenants', '#/audit', '#/site', '#/overview', '#/overview?x=1', '#/login', '#/register']) {
      expect(isKnownPlatformHash(hash), hash).toBe(true)
    }
  })

  it('rejects company-only and unknown links', () => {
    for (const hash of ['#/start', '#/members', '#/activity', '#/nope', '#/products/1']) {
      expect(isKnownPlatformHash(hash), hash).toBe(false)
    }
  })
})

describe('account security pages (ADR-0031)', () => {
  it('maps the three pages, ignoring the token in the query', () => {
    expect(publicRouteOf('#/forgot-password')).toBe('forgot-password')
    expect(publicRouteOf('#/reset-password?token=abc')).toBe('reset-password')
    expect(publicRouteOf('#/verify-email?token=abc')).toBe('verify-email')
  })

  it('knows them as public pages, and for signed-in people too', () => {
    for (const hash of ['#/forgot-password', '#/reset-password', '#/reset-password?token=abc', '#/verify-email?token=abc']) {
      expect(isKnownPublicHash(hash), hash).toBe(true)
      expect(isKnownCompanyHash(hash), hash).toBe(true)
      expect(isKnownPlatformHash(hash), hash).toBe(true)
    }
  })

  it('opens only the two emailed links regardless of the session', () => {
    expect(isEmailLinkHash('#/reset-password?token=abc')).toBe(true)
    expect(isEmailLinkHash('#/verify-email')).toBe(true)
    for (const hash of ['#/forgot-password', '#/login', '#/', '', '#/verify-email/x', '#/reset-passwords']) {
      expect(isEmailLinkHash(hash), hash).toBe(false)
    }
  })

  it('does not accept look-alike links', () => {
    for (const hash of ['#/forgot', '#/reset', '#/verify', '#/reset-password/abc', '#/Verify-Email']) {
      expect(isKnownPublicHash(hash), hash).toBe(false)
    }
  })
})

describe('signedInRedirect', () => {
  it('moves a signed-in user off the guest pages', async () => {
    const { signedInRedirect } = await import('./routes.ts')
    expect(signedInRedirect('#/login', 'platform')).toBe('#/overview')
    expect(signedInRedirect('#/login', 'tenant')).toBe('#/')
    expect(signedInRedirect('#/forgot-password', 'tenant')).toBe('#/')
  })
  it('leaves every other address alone, including e-mail links', async () => {
    const { signedInRedirect } = await import('./routes.ts')
    for (const hash of ['#/register?plan=pro&product=stark', '', '#/', '#/members', '#/tenants', '#/plans', '#/reset-password?token=x', '#/verify-email?token=x', '#/nope']) {
      expect(signedInRedirect(hash, 'tenant')).toBeNull()
      expect(signedInRedirect(hash, 'platform')).toBeNull()
    }
  })
})
