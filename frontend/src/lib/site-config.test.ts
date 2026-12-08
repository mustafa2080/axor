import { describe, expect, it } from 'vitest'
import { parseSiteOrigin, readSiteConfig } from './site-config.ts'

describe('site settings (ADR-0055)', () => {
  it('accepts an https origin and normalises it', () => {
    expect(parseSiteOrigin('https://axor.example')).toBe('https://axor.example')
    expect(parseSiteOrigin(' https://AXOR.example/ ')).toBe('https://axor.example')
    expect(parseSiteOrigin('https://axor.example:8443')).toBe('https://axor.example:8443')
  })

  it('refuses anything that is not a bare https origin', () => {
    for (const value of [undefined, '', '  ', 'axor.example', 'http://axor.example', 'https://axor.example/site', 'https://axor.example?x=1', 'https://axor.example/#x', 'https://user:pw@axor.example', 'javascript:alert(1)', 'not a url']) {
      expect(parseSiteOrigin(value), String(value)).toBeNull()
    }
  })

  it('keeps indexing off by default, and off without an origin even when switched on', () => {
    expect(readSiteConfig({})).toEqual({ origin: null, indexing: false })
    expect(readSiteConfig({ VITE_SITE_INDEXING: 'on' })).toEqual({ origin: null, indexing: false })
    expect(readSiteConfig({ VITE_SITE_ORIGIN: 'http://axor.example', VITE_SITE_INDEXING: 'on' })).toEqual({ origin: null, indexing: false })
    expect(readSiteConfig({ VITE_SITE_ORIGIN: 'https://axor.example' })).toEqual({ origin: 'https://axor.example', indexing: false })
  })

  it('switches indexing on only for the exact value "on" together with an origin', () => {
    expect(readSiteConfig({ VITE_SITE_ORIGIN: 'https://axor.example', VITE_SITE_INDEXING: 'on' })).toEqual({ origin: 'https://axor.example', indexing: true })
    for (const value of ['off', 'true', '1', 'ON', 'yes', '']) {
      expect(readSiteConfig({ VITE_SITE_ORIGIN: 'https://axor.example', VITE_SITE_INDEXING: value }).indexing, value).toBe(false)
    }
  })
})
