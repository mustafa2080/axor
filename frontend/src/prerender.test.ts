import { describe, expect, it } from 'vitest'
import type { PublicPlan, PublicProduct } from './api/company.ts'
import { DEFAULT_HOME } from './lib/home-content.ts'
import { NOT_FOUND_FILE, SYSTEM_SHELL_FILE, buildSitemapXml, renderSite } from './prerender.ts'
import type { RenderedPage } from './prerender.ts'
import type { Preload } from './public/preload.ts'

const on = { origin: 'https://axor.example', indexing: true }
const off = { origin: null, indexing: false }

const stark = { code: 'stark', name: 'STARK', status: 'available', activities: [{ code: 'shipping', name: 'شحن' }] } as PublicProduct
const caprina = { code: 'caprina', name: 'CAPRINA', status: 'coming_soon', activities: [] } as PublicProduct
const hidden = { code: 'old', name: 'OLD', status: 'disabled', activities: [] } as PublicProduct
const basic = {
  code: 'basic',
  activity: null,
  version: 1,
  price: { amountMinor: 49900, currency: 'EGP', billingPeriod: 'monthly' },
  trialDays: 14,
  limits: { users: 5 },
  features: { api_access: false },
} as unknown as PublicPlan
const faq = { title: 'الأسئلة الشائعة', items: [{ question: 'هل فيه تجربة مجانية؟', answer: ['أيوه، لكل باقة مدة تجربة.'] }] }
const data: Preload = {
  catalog: { products: [stark, caprina, hidden], plansByProduct: { stark: [basic] } },
  home: { content: DEFAULT_HOME },
  // null = الصفحة لسه ما اتنشرتش (الـ API بيرجّعها كده).
  pages: { faq: { content: faq }, contact: { content: null }, terms: { content: null }, privacy: { content: null } },
}

const PUBLIC_FILES = ['index.html', 'systems.html', 'plans.html', 'trial.html', 'faq.html', 'contact.html', 'terms.html', 'privacy.html', 'world.html', 'world/future.html', 'world/ai.html', 'world/business.html', 'world/business/logistics.html', 'world/business/owner.html', 'world/innovation.html', 'world/vision.html']
const byFile = (pages: RenderedPage[], file: string) => {
  const page = pages.find((entry) => entry.file === file)
  if (page === undefined) throw new Error(`no ${file}`)
  return page
}
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length
const hrefs = (text: string) => [...text.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((match) => match[1] ?? '')

describe.each([
  ['without data (offline build)', {} as Preload, off],
  ['with data, indexing on', data, on],
])('prerendered site %s', (_name, input, config) => {
  const pages = renderSite(input, config)

  it('writes one file per public page, the generic system shell and the 404 page, and no private page', () => {
    const files = pages.map((page) => page.file)
    const systems = input.catalog === undefined ? [] : ['systems/stark.html', 'systems/caprina.html']
    expect(files).toEqual([...PUBLIC_FILES, ...systems, SYSTEM_SHELL_FILE, NOT_FOUND_FILE])
    expect(files.join(' ')).not.toMatch(/app|login|register|overview|tenants|old/)
  })

  it('gives every page one h1 (none only while a page is a loading shell), a main landmark, a header, a footer and one title', () => {
    for (const page of pages) {
      const loading = page.body.includes('class="loading')
      // With its data a page always has its heading; a shell has it only when the heading does not depend on data.
      if (input.catalog !== undefined && page.file !== SYSTEM_SHELL_FILE) expect(loading, page.file).toBe(false)
      if (loading) expect(count(page.body, /<h1[\s>]/g), page.file).toBeLessThanOrEqual(1)
      else expect(count(page.body, /<h1[\s>]/g), page.file).toBe(1)
      expect(count(page.body, /<main[\s>]/g), page.file).toBe(1)
      expect(count(page.body, /<header[\s>]/g), page.file).toBeGreaterThanOrEqual(1)
      expect(count(page.body, /<footer[\s>]/g), page.file).toBe(1)
      expect(count(page.body, /<nav[\s>]/g), page.file).toBeGreaterThanOrEqual(1)
      expect(count(page.head, /<title>/g), page.file).toBe(1)
      expect(count(page.head, /<meta name="description"/g), page.file).toBe(1)
      expect(count(page.head, /<meta name="robots"/g), page.file).toBe(1)
    }
  })

  it('never skips a heading level', () => {
    for (const page of pages) {
      const levels = [...page.body.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]))
      if (levels.length > 0) expect(levels[0], page.file).toBe(1)
      levels.forEach((level, index) => {
        if (index > 0) expect(level - (levels[index - 1] ?? 0), `${page.file}: h${String(levels[index - 1])} then h${String(level)}`).toBeLessThanOrEqual(1)
      })
    }
  })

  it('links between pages with real anchors a crawler can follow: paths, never hash routes', () => {
    for (const page of pages) {
      const links = hrefs(page.body)
      expect(links.length, page.file).toBeGreaterThan(5)
      for (const href of links) {
        expect(href, page.file).toMatch(/^(\/(?!\/)[^#]*|\/app#\/[a-z-]+(\?[^#]*)?|#[a-z][a-z0-9-]*|mailto:[^ ]+)$/)
        expect(href.startsWith('#/'), `${page.file}: ${href}`).toBe(false)
      }
      for (const path of ['/', '/systems', '/plans', '/trial']) expect(links, `${page.file} → ${path}`).toContain(path)
      expect(links).toContain('/app#/login')
    }
  })

  it('gives every image alt, width and height, and no inline style or event handler anywhere', () => {
    for (const page of pages) {
      for (const [img] of page.body.matchAll(/<img\b[^>]*>/g)) {
        expect(img, page.file).toMatch(/\balt="/)
        expect(img, page.file).toMatch(/\bwidth="\d+"/)
        expect(img, page.file).toMatch(/\bheight="\d+"/)
      }
      expect(page.body, page.file).not.toMatch(/\sstyle=|\son[a-z]+=|<script|<style/)
    }
  })

  it('keeps the 404 page and the system shell noindex and out of the list of addresses', () => {
    for (const file of [NOT_FOUND_FILE, SYSTEM_SHELL_FILE]) {
      const page = byFile(pages, file)
      expect(page.head).toContain('<meta name="robots" content="noindex" />')
      expect(page.head).not.toContain('rel="canonical"')
      expect(page).toMatchObject({ indexable: false, preload: '', path: null })
    }
    expect(byFile(pages, NOT_FOUND_FILE).body).toContain('الصفحة مش موجودة')
  })
})

describe('offline build (no API, origin unknown)', () => {
  const pages = renderSite({}, off)

  it('marks every page noindex, with its own title and no canonical or data block', () => {
    for (const page of pages) {
      expect(page.head, page.file).toContain('<meta name="robots" content="noindex" />')
      expect(page.head, page.file).not.toMatch(/canonical|og:url|ld\+json/)
      expect(page).toMatchObject({ indexable: false, preload: '' })
    }
    expect(new Set(pages.map((page) => /<title>([^<]*)<\/title>/.exec(page.head)?.[1])).size).toBe(pages.length)
  })

  it('carries the navigation and the headings that do not depend on data; the rest is a loading state', () => {
    expect(byFile(pages, 'plans.html').body).toMatch(/<h1[^>]*>[^<]*الباقات/)
    // الرئيسية (الجولة 7): الهيكل اللي من غير بيانات فيه الـ h1 الحقيقي بالنص الافتراضي (نفس اللي بيظهر بعد التحميل
    // طول ما المحتوى ما اتعدّلش)، ومكان الحقائق محجوز، وباقي الأقسام لسه ما اترسمتش.
    const home = byFile(pages, 'index.html').body
    expect(home.match(/<h1[\s>]/g)).toHaveLength(1)
    expect((/<h1 id="home-title">(.*?)<\/h1>/.exec(home)?.[1] ?? '').replace(/<[^>]+>/g, '')).toBe(DEFAULT_HOME.hero.title)
    expect(home).toContain('<div class="web-hero-foot"></div>')
    expect(home).not.toMatch(/id="home-(why|steps|systems|plans|start)"/)
  })

  it('is never indexable, even with indexing switched on: a shell has no content', () => {
    for (const page of renderSite({}, on)) expect(page.indexable, page.file).toBe(false)
  })
})

describe('build with data and indexing on', () => {
  const pages = renderSite(data, on)

  it('renders the content into the HTML: prices, systems and published questions', () => {
    const home = byFile(pages, 'index.html')
    // The second line of the headline sits in its own accent span, so the title is read as text.
    expect(home.body.replace(/<[^>]+>/g, '')).toContain(DEFAULT_HOME.hero.title)
    expect(home.body).toContain('STARK')
    expect(home.body).toMatch(/499/)
    expect(home.body).not.toMatch(/OLD|null|undefined|NaN/)
    expect(byFile(pages, 'plans.html').body).toMatch(/499/)
    expect(byFile(pages, 'systems.html').body).toContain('href="/systems/stark"')
    expect(byFile(pages, 'systems/stark.html').body).toContain('<h1><bdi>STARK</bdi></h1>')
    expect(byFile(pages, 'systems/caprina.html').body).toContain('CAPRINA')
    expect(byFile(pages, 'faq.html').body).toContain('هل فيه تجربة مجانية؟')
  })

  it('embeds only the data each page draws from, as an inert JSON block', () => {
    const read = (file: string) => {
      const block = byFile(pages, file).preload
      const match = /^<script type="application\/json" id="axor-preload">([^<]*)<\/script>$/.exec(block)
      expect(match, file).not.toBeNull()
      return JSON.parse(match?.[1] ?? '{}') as Preload
    }
    expect(Object.keys(read('index.html')).sort()).toEqual(['catalog', 'home', 'pages'])
    expect(Object.keys(read('plans.html'))).toEqual(['catalog'])
    expect(Object.keys(read('faq.html'))).toEqual(['pages'])
    expect(read('terms.html')).toEqual({ pages: { terms: { content: null } } })
  })

  it('indexes the pages whose content is known and nothing else', () => {
    const indexable = pages.filter((page) => page.indexable).map((page) => page.path)
    expect(indexable).toEqual(['/', '/systems', '/plans', '/trial', '/faq', '/systems/stark', '/systems/caprina'])
    for (const page of pages) expect(page.head.includes('content="index,follow"'), page.file).toBe(page.indexable)
    const sitemap = buildSitemapXml(on, indexable.filter((path): path is string => path !== null)) ?? ''
    expect(sitemap).not.toMatch(/app|login|contact|terms|privacy|404|_system/)
    expect(count(sitemap, /<loc>/g)).toBe(7)
  })

  it('puts the canonical address and the JSON-LD in the head', () => {
    expect(byFile(pages, 'index.html').head).toContain('<link rel="canonical" href="https://axor.example/" />')
    expect(byFile(pages, 'index.html').head).toMatch(/"@type":"Organization"/)
    expect(byFile(pages, 'systems/stark.html').head).toMatch(/"@type":"Product"[\s\S]*"price":"499.00"/)
    expect(byFile(pages, 'systems/caprina.html').head).not.toContain('"Product"')
    expect(byFile(pages, 'faq.html').head).toContain('"@type":"FAQPage"')
  })

  it('renders the same HTML twice: no state leaks from one page to the next', () => {
    const again = renderSite(data, on)
    expect(again.map((page) => page.body)).toEqual(pages.map((page) => page.body))
    expect(renderSite({}, off).map((page) => page.body)).toEqual(renderSite({}, off).map((page) => page.body))
    // Three whole-site renders: a busy machine needs more than the default 5 s.
  }, 30_000)
})
