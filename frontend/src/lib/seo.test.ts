import { describe, expect, it } from 'vitest'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { DEFAULT_HOME } from './home-content.ts'
import { BRAND, SHARE_IMAGE, clampDescription, faqJsonLd, hasKnownContent, headFor, headHtml, jsonForScript, notFoundHead, productJsonLd, systemShellHead } from './seo.ts'
import type { SeoData } from './seo.ts'
import { MARKETING_PATHS, STATIC_MARKETING_ROUTES } from './site-routes.ts'
import type { MarketingMatch } from './site-routes.ts'

const ORIGIN = 'https://axor.example'
const on = { origin: ORIGIN, indexing: true }
const off = { origin: ORIGIN, indexing: false }
const unset = { origin: null, indexing: false }

const stark = { code: 'stark', name: 'STARK', status: 'available', activities: [{ code: 'shipping', name: 'شحن' }] } as PublicProduct
const caprina = { code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [] } as PublicProduct
const basic = {
  code: 'basic',
  activity: null,
  version: 1,
  price: { amountMinor: 49900, currency: 'EGP', billingPeriod: 'monthly' },
  trialDays: 14,
  limits: { users: 5 },
  features: { api_access: false },
} as unknown as PublicPlan
const yearly = { ...basic, code: 'pro', price: { amountMinor: 1299050, currency: 'EGP', billingPeriod: 'yearly' } } as unknown as PublicPlan

const faq = { title: 'الأسئلة الشائعة', items: [{ question: 'سؤال <حقيقي> & مهم؟', answer: ['فقرة أولى.', 'فقرة تانية.'] }] }
const legal = { title: 'الشروط', updatedOn: '2026-11-01', sections: [{ heading: 'بند', paragraphs: ['نص.'] }] }
const full: SeoData = {
  catalog: { products: [stark, caprina], plansByProduct: { stark: [basic, yearly] } },
  home: { content: DEFAULT_HOME },
  pages: { faq: { content: faq }, terms: { content: legal } },
}

const fixed: MarketingMatch[] = STATIC_MARKETING_ROUTES.map((route) => ({ route, code: null }))
const all: MarketingMatch[] = [...fixed, { route: 'system', code: 'stark' }, { route: 'system', code: 'caprina' }]
const types = (head: { jsonLd: Array<Record<string, unknown>> }) => head.jsonLd.map((item) => item['@type'])

describe('head of every public page', () => {
  it('has its own title and description, within the usual lengths', () => {
    for (const data of [{}, full]) {
      const heads = all.map((match) => headFor(match, data, on))
      expect(new Set(heads.map((head) => head.title)).size, 'titles').toBe(data === full ? all.length : all.length - 1)
      for (const head of heads) {
        expect(head.title).toContain(BRAND)
        expect(head.title.length).toBeLessThanOrEqual(70)
        expect(head.description.length).toBeGreaterThanOrEqual(25)
        expect(head.description.length).toBeLessThanOrEqual(160)
        expect(head.title + head.description).not.toMatch(/null|undefined|NaN/)
      }
      const known = heads.filter((_, index) => data === full || all[index]?.route !== 'system')
      expect(new Set(known.map((head) => head.description)).size).toBe(known.length)
    }
  })

  it('has a canonical address on the configured origin, without filters', () => {
    for (const route of STATIC_MARKETING_ROUTES) expect(headFor({ route, code: null }, full, on).canonical).toBe(ORIGIN + MARKETING_PATHS[route])
    expect(headFor({ route: 'system', code: 'stark' }, full, on).canonical).toBe(`${ORIGIN}/systems/stark`)
    expect(headFor({ route: 'home', code: null }, full, on).image).toBe(ORIGIN + SHARE_IMAGE.path)
  })

  it('has no canonical, share image or JSON-LD while the origin is unknown, and is noindex', () => {
    for (const match of all) {
      const head = headFor(match, full, unset)
      expect(head).toMatchObject({ canonical: null, image: null, jsonLd: [], robots: 'noindex' })
      const out = headHtml(head)
      expect(out).not.toMatch(/rel="canonical"|og:url|og:image|twitter:image|ld\+json/)
      expect(out).toContain('<meta name="twitter:card" content="summary" />')
    }
  })
})

describe('robots', () => {
  it('is noindex on every page while indexing is off', () => {
    for (const match of all) expect(headFor(match, full, off).robots, match.route).toBe('noindex')
  })

  it('is index,follow only when indexing is on and the content is known at build', () => {
    const robots = (match: MarketingMatch, data: SeoData) => headFor(match, data, on).robots
    // A page rendered without its data is a loading shell: never indexed.
    for (const route of STATIC_MARKETING_ROUTES) expect(robots({ route, code: null }, {}), route).toBe('noindex')
    for (const route of ['home', 'systems', 'plans', 'trial'] as const) expect(robots({ route, code: null }, full), route).toBe('index,follow')
    expect(robots({ route: 'plans', code: null }, { home: full.home })).toBe('noindex')
    expect(robots({ route: 'home', code: null }, { catalog: full.catalog })).toBe('noindex')
    // Info pages come from the site editor: indexable only when published.
    expect(robots({ route: 'faq', code: null }, full)).toBe('index,follow')
    expect(robots({ route: 'terms', code: null }, full)).toBe('index,follow')
    expect(robots({ route: 'privacy', code: null }, full)).toBe('noindex')
    expect(robots({ route: 'contact', code: null }, { pages: { contact: { content: { title: 1 } } } })).toBe('noindex')
    // A system page needs the product in the catalog.
    expect(robots({ route: 'system', code: 'stark' }, full)).toBe('index,follow')
    expect(robots({ route: 'system', code: 'stark' }, {})).toBe('noindex')
    expect(robots({ route: 'system', code: 'nope' }, full)).toBe('noindex')
    expect(hasKnownContent({ route: 'system', code: 'nope' }, full)).toBe(false)
  })

  it('is always noindex on the 404 page, which has no canonical', () => {
    expect(notFoundHead(on)).toMatchObject({ robots: 'noindex', canonical: null, jsonLd: [] })
    expect(systemShellHead(on)).toMatchObject({ robots: 'noindex', canonical: null, jsonLd: [] })
  })
})

describe('JSON-LD: only what is real', () => {
  it('home: Organization and WebSite', () => {
    const head = headFor({ route: 'home', code: null }, full, on)
    expect(types(head)).toEqual(['Organization', 'WebSite'])
    expect(head.jsonLd[0]).toMatchObject({ name: 'AXOR', url: `${ORIGIN}/`, logo: `${ORIGIN}/images/brand/axor-logo-512.png` })
    expect(JSON.stringify(head.jsonLd)).not.toMatch(/SearchAction|sameAs|telephone|address/)
  })

  it('inner pages: a breadcrumb back to home', () => {
    const head = headFor({ route: 'plans', code: null }, full, on)
    expect(types(head)).toEqual(['BreadcrumbList'])
    expect(head.jsonLd[0]?.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: 'الباقات والأسعار', item: `${ORIGIN}/plans` },
    ])
  })

  it('system page: Product with one Offer per plan, prices from the catalog in major units', () => {
    const head = headFor({ route: 'system', code: 'stark' }, full, on)
    expect(types(head)).toEqual(['BreadcrumbList', 'Product'])
    const product = head.jsonLd[1] as { name: string; offers: Array<Record<string, unknown>> }
    expect(product.name).toBe('STARK')
    expect(product.offers.map((offer) => [offer.price, offer.priceCurrency])).toEqual([['499.00', 'EGP'], ['12990.50', 'EGP']])
    expect(product.offers[0]?.priceSpecification).toMatchObject({ billingDuration: 'P1M' })
    expect(product.offers[1]?.priceSpecification).toMatchObject({ billingDuration: 'P1Y' })
  })

  it('never invents ratings, reviews, availability, descriptions or images', () => {
    for (const match of all) {
      expect(JSON.stringify(headFor(match, full, on).jsonLd)).not.toMatch(/aggregateRating|"review"|ratingValue|reviewCount|availability|"description"|"image"/)
    }
  })

  it('no Product for a coming-soon system, for a system without plans, or for a plan with a broken price', () => {
    expect(types(headFor({ route: 'system', code: 'caprina' }, full, on))).toEqual(['BreadcrumbList'])
    expect(productJsonLd(ORIGIN, caprina, [basic])).toBeNull()
    expect(productJsonLd(ORIGIN, stark, [])).toBeNull()
    const broken = [
      { ...basic, price: { ...basic.price, amountMinor: Number.NaN } },
      { ...basic, price: { ...basic.price, amountMinor: -1 } },
      { ...basic, price: { ...basic.price, currency: 'egp' } },
      { ...basic, price: null },
    ] as unknown as PublicPlan[]
    expect(productJsonLd(ORIGIN, stark, broken)).toBeNull()
    expect(types(headFor({ route: 'system', code: 'stark' }, {}, on))).toEqual([])
  })

  it('FAQPage only from published questions', () => {
    expect(types(headFor({ route: 'faq', code: null }, full, on))).toEqual(['BreadcrumbList', 'FAQPage'])
    expect(types(headFor({ route: 'faq', code: null }, {}, on))).toEqual([])
    expect(types(headFor({ route: 'faq', code: null }, { pages: { faq: { content: { title: 'x', items: [] } } } }, on))).toEqual([])
    expect(faqJsonLd(faq).mainEntity).toEqual([{ '@type': 'Question', name: faq.items[0]?.question, acceptedAnswer: { '@type': 'Answer', text: 'فقرة أولى.\nفقرة تانية.' } }])
  })
})

describe('head as HTML', () => {
  it('writes the title, description, robots, canonical, Open Graph and Twitter tags once each', () => {
    const out = headHtml(headFor({ route: 'plans', code: null }, full, on))
    const once = [
      '<title>الباقات والأسعار | AXOR</title>',
      '<meta name="robots" content="index,follow" />',
      '<link rel="canonical" href="https://axor.example/plans" />',
      '<meta property="og:url" content="https://axor.example/plans" />',
      '<meta property="og:type" content="website" />',
      '<meta property="og:locale" content="ar_EG" />',
      '<meta property="og:title" content="الباقات والأسعار | AXOR" />',
      '<meta property="og:image" content="https://axor.example/images/brand/axor-share-1200x630.png" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta name="twitter:card" content="summary_large_image" />',
      '<meta name="twitter:image" content="https://axor.example/images/brand/axor-share-1200x630.png" />',
    ]
    for (const tag of once) expect(out.split(tag).length - 1, tag).toBe(1)
    for (const name of ['name="description"', 'property="og:description"', 'name="twitter:title"', 'name="twitter:description"']) expect(out.split(name).length - 1, name).toBe(1)
  })

  it('escapes text in attributes and keeps JSON-LD unable to close its script', () => {
    const evil = { ...stark, name: '</script><script>alert(1)</script>"&' } as PublicProduct
    const out = headHtml(headFor({ route: 'system', code: 'stark' }, { catalog: { products: [evil], plansByProduct: { stark: [basic] } } }, on))
    expect(out).not.toContain('<script>alert')
    expect(out).not.toContain('</script><script>')
    expect(out).toContain('&lt;/script&gt;')
    const blocks = [...out.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? '')
    expect(blocks).toHaveLength(2)
    for (const block of blocks) {
      expect(block).not.toMatch(/[<>&]/)
      expect(() => JSON.parse(block)).not.toThrow()
    }
    expect((JSON.parse(blocks[1] ?? '{}') as { name: string }).name).toBe(evil.name)
    // No script in the head other than data blocks.
    expect(out.replace(/<script type="application\/ld\+json">/g, '')).not.toContain('<script')
  })

  it('jsonForScript round-trips and hides the characters HTML cares about', () => {
    const value = { text: '<!-- </script> & \u2028\u2029 عربي' }
    const out = jsonForScript(value)
    expect(out).not.toMatch(/[<>&\u2028\u2029]/)
    expect(JSON.parse(out)).toEqual(value)
  })
})

describe('clampDescription', () => {
  it('keeps short text, collapses whitespace, and cuts long text at a word', () => {
    expect(clampDescription('  نص   قصير\n هنا ')).toBe('نص قصير هنا')
    const long = clampDescription('كلمة '.repeat(60))
    expect(long.length).toBeLessThanOrEqual(160)
    expect(long.endsWith('كلمة…')).toBe(true)
    expect(clampDescription('x'.repeat(300)).length).toBe(160)
  })
})
