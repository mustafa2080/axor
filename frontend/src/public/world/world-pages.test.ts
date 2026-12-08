import { describe, expect, it } from 'vitest'
import type { PublicPlan } from '../../api/company.ts'
import { headFor, hasKnownContent } from '../../lib/seo.ts'
import { MARKETING_PATHS, WORLD_ROUTES, isWorldRoute, matchMarketingPath, pageFileOf } from '../../lib/site-routes.ts'
import { DEFAULT_WORLD, WORLD_KEYS } from '../../lib/world-content.ts'
import { WORLD_KEY_OF_ROUTE, WORLD_META } from '../../lib/world-meta.ts'
import { renderSite } from '../../prerender.ts'
import type { Preload } from '../preload.ts'

const catalog: NonNullable<Preload['catalog']> = {
  products: [
    { code: 'stark', name: 'STARK', status: 'available' as const, activities: [{ code: 'shipping', name: 'شحن' }] },
    { code: 'caprina', name: 'CAPRINA', status: 'coming_soon' as const, activities: [] },
  ],
  plansByProduct: {
    stark: [{ code: 'basic', activity: null, version: 1, price: { amountMinor: 49900, currency: 'EGP', billingPeriod: 'monthly' }, trialDays: 14, limits: { users: 5 }, features: {} } as unknown as PublicPlan],
  },
}
const on = { origin: 'https://axor.example', indexing: true }

describe('مسارات عالم AXOR', () => {
  it('التمان مسارات بتتعرف، وأي مسار تاني تحت /world مش صفحة', () => {
    expect(WORLD_ROUTES.map((route) => MARKETING_PATHS[route])).toEqual(['/world', '/world/future', '/world/ai', '/world/business', '/world/business/logistics', '/world/business/owner', '/world/innovation', '/world/vision'])
    for (const route of WORLD_ROUTES) {
      expect(matchMarketingPath(MARKETING_PATHS[route])?.route).toBe(route)
      expect(isWorldRoute(route)).toBe(true)
    }
    for (const missing of ['/world/x', '/world/business/x', '/world/ai/more', '/worlds', '/world/future/']) expect(matchMarketingPath(missing)?.route ?? null, missing).not.toBe('world')
    expect(matchMarketingPath('/world/x')).toBeNull()
    expect(matchMarketingPath('/world/business/logistics/x')).toBeNull()
    expect(isWorldRoute('plans')).toBe(false)
  })

  it('اسم ملف كل صفحة من مسارها', () => {
    expect(pageFileOf('home')).toBe('index.html')
    expect(pageFileOf('plans')).toBe('plans.html')
    expect(pageFileOf('world')).toBe('world.html')
    expect(pageFileOf('worldAi')).toBe('world/ai.html')
    expect(pageFileOf('worldLogistics')).toBe('world/business/logistics.html')
  })

  it('كل مسار ليه عالم، والعنوان والوصف في مكان واحد', () => {
    expect(Object.values(WORLD_KEY_OF_ROUTE).sort()).toEqual([...WORLD_KEYS].sort())
    for (const key of WORLD_KEYS) {
      expect(DEFAULT_WORLD[key].title).toBe(WORLD_META[key].title)
      expect(DEFAULT_WORLD[key].description).toBe(WORLD_META[key].description)
      expect(WORLD_META[key].description.length).toBeGreaterThan(50)
      expect(WORLD_META[key].description.length).toBeLessThanOrEqual(160)
    }
  })
})

describe('وسوم الـ head لصفحات العوالم', () => {
  it('عنوان ووصف وcanonical لكل صفحة، والاسم ما بيتكررش في عنوان المدخل', () => {
    const titles = new Set<string>()
    for (const route of WORLD_ROUTES) {
      const head = headFor({ route, code: null }, { catalog }, on)
      titles.add(head.title)
      expect(head.title).toMatch(/AXOR/)
      expect(head.title.match(/AXOR/g)?.length, head.title).toBe(1)
      expect(head.canonical).toBe(`https://axor.example${MARKETING_PATHS[route]}`)
      expect(head.description).toBe(WORLD_META[WORLD_KEY_OF_ROUTE[route]].description)
    }
    expect(titles.size).toBe(WORLD_ROUTES.length)
  })

  it('طول ما النص مسودة الصفحة noindex حتى والفهرسة شغالة والكتالوج معروف', () => {
    for (const route of WORLD_ROUTES) {
      expect(WORLD_META[WORLD_KEY_OF_ROUTE[route]].draft).toBe(true)
      expect(hasKnownContent({ route, code: null }, { catalog })).toBe(false)
      const head = headFor({ route, code: null }, { catalog }, on)
      expect(head.robots).toBe('noindex')
      expect(head.jsonLd).toEqual([])
    }
  })
})

describe.each([
  ['من غير بيانات', {} as Preload],
  ['بالكتالوج', { catalog } as Preload],
])('الـ HTML الجاهز لصفحات العوالم (%s)', (_name, data) => {
  const pages = renderSite(data, on).filter((page) => page.file === 'world.html' || page.file.startsWith('world/'))

  it('تمان صفحات، كل واحدة h1 واحد وmain واحد وشريط العوالم والمخرج الدايم', () => {
    expect(pages).toHaveLength(8)
    for (const page of pages) {
      expect(page.body.match(/<h1[\s>]/g), page.file).toHaveLength(1)
      expect(page.body.match(/<main[\s>]/g), page.file).toHaveLength(1)
      expect(page.body, page.file).toContain(`aria-label="${DEFAULT_WORLD.chrome.navLabel}"`)
      expect(page.body, page.file).toContain(`href="${MARKETING_PATHS.systems}"`)
      expect(page.body, page.file).toContain(`href="${MARKETING_PATHS.plans}"`)
      expect(page.body, page.file).not.toMatch(/\bnull\b|undefined|NaN/)
      expect(page.body, page.file).not.toMatch(/ style="/)
      expect(page.indexable, page.file).toBe(false)
    }
  })

  it('شريط العوالم: المدخل والخمس عوالم اللي المدخل بيقول عليهم، وعالمين حلول الأعمال صف تاني جوه عوالمها بس', () => {
    expect(DEFAULT_WORLD.hub.lead).toContain('خمس عوالم')
    const links = (body: string, list: string) => [...(body.match(new RegExp(`<ul class="${list}"[^>]*>.*?</ul>`))?.[0] ?? '').matchAll(/href="([^"]+)"/g)].map((match) => match[1])
    for (const page of pages) {
      expect(links(page.body, 'world-chrome-links'), page.file).toEqual(['/world', '/world/future', '/world/ai', '/world/business', '/world/innovation', '/world/vision'])
      const business = page.file.startsWith('world/business')
      expect(links(page.body, 'world-chrome-links world-chrome-sub'), page.file).toEqual(business ? ['/world/business/logistics', '/world/business/owner'] : [])
      // صفحة واحدة بس متعلّمة «الصفحة الحالية».
      expect(page.body.match(/<nav class="world-chrome".*?<\/nav>/)?.[0].match(/aria-current="page"/g), page.file).toHaveLength(1)
    }
  })

  it('المدخل: صوت واحد. قبل الجولة فقاعة الترحيب بس، ومفيش فقاعة مرشد تانية في الـ HTML الجاهز', () => {
    const hub = pages.find((page) => page.file === 'world.html')?.body ?? ''
    expect(hub.match(/class="[^"]*world-bubble[^"]*"/g)).toHaveLength(1)
    expect(hub).not.toContain('world-guide')
  })

  it('المدخل: جملة الترحيب وزرار البداية كرابط حقيقي، كروت العوالم الخمسة والنظامين، ومن غير فيديو', () => {
    const hub = pages.find((page) => page.file === 'world.html')?.body ?? ''
    expect(hub).toContain(DEFAULT_WORLD.hub.welcome)
    expect(hub).toContain(DEFAULT_WORLD.guide.start)
    for (const path of ['/world/future', '/world/ai', '/world/business', '/world/innovation', '/world/vision', '/systems/stark', '/systems/caprina']) expect(hub).toContain(`href="${path}"`)
    expect(hub).not.toContain(DEFAULT_WORLD.chrome.video.label)
    expect(hub).not.toContain('<video')
    // المرشد بيظهر في المتصفح بس: الـ HTML الجاهز من غير أزرار ميتة.
    expect(hub).not.toContain(DEFAULT_WORLD.guide.next)
    // الـ canvas للشكل بس.
    expect(hub).toMatch(/<canvas[^>]*aria-hidden="true"/)
  })

  it('الصور كلها بنص بديل ومقاس، وصورة واحدة بس eager بأولوية', () => {
    for (const page of pages) {
      const images = page.body.match(/<img[^>]*>/g) ?? []
      for (const image of images) {
        expect(image, page.file).toMatch(/ alt="/)
        expect(image, page.file).toMatch(/ width="\d+"/)
        expect(image, page.file).toMatch(/ height="\d+"/)
      }
      expect(images.filter((image) => /fetchpriority="high"/i.test(image)).length, page.file).toBeLessThanOrEqual(1)
    }
  })

  it('اللوجستيات بتوصّل لـ STARK، وأصحاب الأعمال لـ CAPRINA من غير أي مزايا مخترعة', () => {
    const logistics = pages.find((page) => page.file === 'world/business/logistics.html')?.body ?? ''
    for (const href of ['/systems/stark', '/plans?product=stark', '/trial']) expect(logistics).toContain(`href="${href}`)
    const owner = pages.find((page) => page.file === 'world/business/owner.html')?.body ?? ''
    expect(owner).toContain('CAPRINA')
    expect(owner).toContain(DEFAULT_WORLD.owner.notYet)
    expect(owner).toContain('href="/world/business/logistics"')
    // النظام اللي لسه «قريباً» مفيش دعوة تشوفه: لا «شوف النظام CAPRINA» ولا رابط لصفحته، في أي حالة للكتالوج.
    expect(owner).not.toContain(DEFAULT_WORLD.guide.onwardSystem)
    expect(owner).not.toContain('href="/systems/caprina"')
    // وطريق الرجوع موجود: كل الأنظمة والباقات. واللوجستيات لسه بتدعو لـ STARK.
    for (const href of [MARKETING_PATHS.systems, MARKETING_PATHS.plans]) expect(owner).toContain(`href="${href}"`)
    expect(logistics).toContain(DEFAULT_WORLD.guide.onwardSystem)
    if ('catalog' in data) {
      expect(logistics).toContain('499')
      expect(logistics).toContain('شحن')
      expect(owner).toContain(DEFAULT_WORLD.hub.comingSoon)
    } else {
      expect(logistics).not.toContain('499')
    }
  })
})
