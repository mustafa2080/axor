import { describe, expect, it } from 'vitest'
import { internalTarget } from './site-location.ts'
import type { LinkClick, LinkTarget } from './site-location.ts'

const ORIGIN = 'https://axor.example'
const click = (over: Partial<LinkClick> = {}): LinkClick => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...over })
const link = (over: Partial<LinkTarget> = {}): LinkTarget => ({ origin: ORIGIN, pathname: '/plans', search: '', hash: '', target: '', hasDownload: false, ...over })

describe('which link clicks navigate without a page load', () => {
  it('a plain click on a public page link, with its filters', () => {
    expect(internalTarget(click(), link(), ORIGIN)).toBe('/plans')
    expect(internalTarget(click(), link({ search: '?product=stark&view=cards' }), ORIGIN)).toBe('/plans?product=stark&view=cards')
    expect(internalTarget(click(), link({ pathname: '/systems/stark' }), ORIGIN)).toBe('/systems/stark')
    expect(internalTarget(click(), link({ pathname: '/' }), ORIGIN)).toBe('/')
  })

  it('leaves the browser alone for new-tab clicks, other buttons and handled clicks', () => {
    for (const over of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      expect(internalTarget(click(over), link(), ORIGIN), JSON.stringify(over)).toBeNull()
    }
  })

  it('leaves the browser alone for the application, other sites, downloads, new windows, fragments and unknown paths', () => {
    expect(internalTarget(click(), link({ pathname: '/app', hash: '#/login' }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ pathname: '/app' }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ origin: 'https://evil.example' }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ hasDownload: true }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ target: '_blank' }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ hash: '#home-faq' }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ pathname: '/robots.txt' }), ORIGIN)).toBeNull()
    expect(internalTarget(click(), link({ pathname: '/api/v1/health' }), ORIGIN)).toBeNull()
  })
})
