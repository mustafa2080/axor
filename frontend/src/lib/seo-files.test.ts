import { describe, expect, it } from 'vitest'
import { buildRobotsTxt, buildSitemapXml } from './seo-files.ts'

const on = { origin: 'https://axor.example', indexing: true }
const off = { origin: 'https://axor.example', indexing: false }
const unset = { origin: null, indexing: false }

describe('sitemap.xml', () => {
  it('is not written while indexing is off or the origin is unknown', () => {
    expect(buildSitemapXml(off, ['/', '/plans'])).toBeNull()
    expect(buildSitemapXml(unset, ['/', '/plans'])).toBeNull()
  })

  it('lists each given page once, as an absolute address, in well-formed XML', () => {
    const xml = buildSitemapXml(on, ['/plans', '/', '/systems/stark', '/plans']) ?? ''
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')).toBe(true)
    expect(xml.trimEnd().endsWith('</urlset>')).toBe(true)
    expect([...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1])).toEqual(['https://axor.example/', 'https://axor.example/plans', 'https://axor.example/systems/stark'])
    expect((xml.match(/<url>/g) ?? []).length).toBe((xml.match(/<\/url>/g) ?? []).length)
  })

  it('escapes what XML needs escaped', () => {
    expect(buildSitemapXml(on, ['/systems/a&b<c'])).toContain('<loc>https://axor.example/systems/a&#38;b&#60;c</loc>')
  })
})

describe('robots.txt', () => {
  it('allows crawling, keeps the API out, and names the sitemap only when there is one', () => {
    const withMap = buildRobotsTxt(on, true)
    expect(withMap).toContain('User-agent: *\nAllow: /\nDisallow: /api/\n')
    expect(withMap).toContain('Sitemap: https://axor.example/sitemap.xml')
    expect(withMap).not.toMatch(/Disallow: \/(app)?$/m)
    for (const text of [buildRobotsTxt(off, false), buildRobotsTxt(unset, false), buildRobotsTxt(on, false)]) {
      expect(text).toContain('User-agent: *\nAllow: /\nDisallow: /api/\n')
      expect(text).not.toContain('Sitemap:')
    }
  })

  it('says in a comment when indexing is off', () => {
    expect(buildRobotsTxt(off, false)).toContain('Indexing is switched off')
    expect(buildRobotsTxt(on, true)).not.toContain('Indexing is switched off')
  })
})
