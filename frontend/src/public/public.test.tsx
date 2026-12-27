import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { AuthLayout } from '../auth/AuthLayout.tsx'
import { BUILTIN_IMAGES, DEFAULT_HOME } from '../lib/home-content.ts'
import { HeroNote, HomeFaq, HomeGallery, HomeView } from './HomePage.tsx'
import { PageView } from './InfoPages.tsx'
import { PlanCompare } from './PlanCompare.tsx'
import { compareRows } from './compare-rows.tsx'
import { isPlaceholderEmail } from '../lib/site-info.ts'
import { PlanColumns, PlanList } from './plan-parts.tsx'
import { SiteClosing } from './site-links.tsx'
import { SystemsIndex } from './system-parts.tsx'
import type { CatalogState } from './usePublicCatalog.ts'

const html = renderToStaticMarkup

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
const pro = { ...basic, code: 'pro', price: { ...basic.price, amountMinor: 129900 }, limits: { users: null }, features: { api_access: true } } as unknown as PublicPlan
const ready: CatalogState = { status: 'ready', products: [stark, caprina], plansByProduct: { stark: [basic, pro] } }

/**
 * Values that must never reach the page, and things earlier redesigns removed that must not come back (filler
 * kickers, trust rows, mock product shots). The AI Navy direction (ADR-0057) brings back icons, chips and
 * reveal on purpose, so those are no longer on this list.
 */
const FORBIDDEN = [/null|undefined|NaN|Invalid Date/, / style=/, /class="[^"]*\b(pub-|eyebrow|kicker|trust|plan-card|mock)/, /Powered by AI/i]
function expectClean(out: string) {
  // Attribute values such as aria-current="true" are fine; the text and class names are what we check.
  for (const pattern of FORBIDDEN) expect(out).not.toMatch(pattern)
}

describe('home page', () => {
  it('says the trial rule from the live catalog in the hero, and keeps the price out of it', () => {
    const out = html(<HomeView content={DEFAULT_HOME} catalog={ready} />)
    expect(out).toContain('<h1 id="home-title">')
    const hero = out.slice(0, out.indexOf('id="home-systems"'))
    expect(hero).toContain('class="web-hero-note"')
    expect(hero.replace(/<[^>]+>/g, '')).toContain('تجربة مجانية 14 يوم، من غير بيانات دفع')
    // «الباقات من» مرة واحدة في الصفحة: في عرض النظام تحت الهيرو.
    expect(hero).not.toContain('499')
    expect(out.match(/الباقات من/g)).toHaveLength(1)
    // ألواح الهولوجرام اللي الروبوت بيشاور عليها فيها الأنظمة من الكتالوج، وهي زينة.
    expect(hero).toMatch(/<div class="web-hero-holo web-hero-holo-main float" aria-hidden="true">/)
    expect(hero).toContain('<bdi>STARK</bdi>')
    expect(out).toContain('CAPRINA')
    expect(out).not.toContain('product=caprina')
    expectClean(out)
  })

  it('keeps the real h1, lead and actions in the loading shell (the data-free prerender), with the facts and sections pending', () => {
    const out = html(<HomeView content={DEFAULT_HOME} catalog={{ status: 'loading' }} loading />)
    const full = html(<HomeView content={DEFAULT_HOME} catalog={ready} />)
    const h1 = /<h1 id="home-title">.*?<\/h1>/
    expect(out.match(h1)?.[0]).toBe(full.match(h1)?.[0])
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1)
    expect(out).toContain('aria-labelledby="home-title"')
    expect(out).toContain(DEFAULT_HOME.hero.lead)
    expect(out).toContain('<div class="web-hero-foot"></div>')
    expect(out).not.toContain('web-hero-note')
    expect(out).not.toContain('home-why')
    expectClean(out)
  })

  it('omits the facts table and the live sections when the catalog is loading, failed, empty or absent', () => {
    const states: Array<CatalogState | null> = [null, { status: 'loading' }, { status: 'error', message: 'تعذّر التحميل' }, { status: 'ready', products: [], plansByProduct: {} }]
    for (const catalog of states) {
      const out = html(<HomeView content={DEFAULT_HOME} catalog={catalog} />)
      expect(out).not.toContain('web-hero-note')
      expect(out).toContain('class="web-hero-foot"')
      expect(out).not.toContain('home-systems')
      expect(out).not.toContain('home-plans')
      expect(out).toContain('<h1 id="home-title">')
      expectClean(out)
    }
    expect(html(<HeroNote catalog={null} />)).toBe('')
    expect(html(<HeroNote catalog={{ status: 'ready', products: [caprina], plansByProduct: {} }} />)).toBe('')
  })

  it('hides the gallery by default, and loads only the hero image eagerly', () => {
    const out = html(<HomeView content={DEFAULT_HOME} catalog={ready} />)
    expect(DEFAULT_HOME.gallery.items).toHaveLength(0)
    expect(out).not.toContain('home-gallery')
    expect(out).not.toContain('web-gallery-photo')
    const images = [...out.matchAll(/<img\b[^>]*>/g)].map(([tag]) => tag)
    // الخلفية، ثم الصورة الثابتة لروبوت الهيرو (بديل المجسّم 3D). أقسام «رسم ونص» ألواح مرسومة من غير صور.
    expect(images).toHaveLength(2)
    expect(out.match(/class="web-art" data-art="(compare|trial)" aria-hidden="true"/g)).toHaveLength(DEFAULT_HOME.splits.items.length)
    expect(out).not.toMatch(/hologram-dashboard|control-room/)
    expect(images.filter((tag) => tag.includes('fetchPriority="high"') || tag.includes('fetchpriority="high"'))).toHaveLength(1)
    expect(images[0]).toContain('web-hero-img')
    expect(images[0]).not.toContain('loading="lazy"')
    expect(images[0]).not.toContain('/images/ai/hero-robot')
    expect(images[1]).toContain('scene-3d-still')
    for (const tag of images.slice(1)) expect(tag).toContain('loading="lazy"')
    for (const tag of images) {
      expect(tag).toMatch(/\balt="[^"]+"/)
      expect(tag).toMatch(/\bwidth="\d+"/)
      expect(tag).toMatch(/\bheight="\d+"/)
      expect(tag).toMatch(/\bsrcSet="|\bsrcset="/)
    }
    expect(out).not.toContain(DEFAULT_HOME.gallery.title)
    expect(html(<HomeGallery title="المعرض" items={[]} />)).toBe('')
  })

  it('puts the 3D guide robot in the hero with a still image behind a hidden canvas, and leaves it out of the editor preview', () => {
    const out = html(<HomeView content={DEFAULT_HOME} catalog={ready} />)
    const hero = out.slice(out.indexOf('class="web-hero band-dark"'), out.indexOf('id="home-systems"'))
    expect(hero).toMatch(/<div class="web-hero-robot"><div class="scene-3d robot-stage" data-3d="off"[^>]*>/)
    expect(hero).toMatch(/<img class="scene-3d-still"[^>]*alt="[^"]+"/)
    expect(hero).toMatch(/<canvas class="scene-3d-canvas" aria-hidden="true">/)
    // The page reads in full without the scene: headline, lead and both actions are plain HTML.
    expect(hero.replace(/<[^>]+>/g, '')).toContain(DEFAULT_HOME.hero.lead)
    // One robot only: the default backdrop is not the picture of another robot.
    expect(hero).not.toContain('/images/ai/hero-robot')
    const preview = html(<HomeView content={DEFAULT_HOME} preview />)
    expect(preview).toContain('<div class="web-hero-robot"></div>')
    expect(preview).not.toContain('<canvas')
  })

  it('draws the gallery as a captioned grid once the owner adds images', () => {
    const items = BUILTIN_IMAGES.slice(0, 2).map((url) => ({ url, alt: 'ممر مخزن برفوف', caption: 'المخازن' }))
    const out = html(<HomeGallery title="من الشغل" items={items} />)
    expect(out).toContain('id="home-gallery"')
    expect(out.match(/<img /g)).toHaveLength(2)
    expect(out).toContain('<figcaption>المخازن</figcaption>')
    expect(out).toContain('data-count="2"')
  })

  it('sets the second line of the headline in the accent, and follows the section order of the spec', () => {
    const out = html(<HomeView content={DEFAULT_HOME} catalog={ready} />)
    expect(out).toMatch(/<h1 id="home-title">[^<]+ <span class="web-hero-accent accent-line">[^<]+<\/span><\/h1>/)
    expect(out.replace(/<[^>]+>/g, '')).toContain(DEFAULT_HOME.hero.title)
    const order = ['id="home-title"', 'id="home-systems"', 'id="home-why"', 'id="home-steps"', 'class="web-splits"', 'id="home-start"'].map((mark) => out.indexOf(mark))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // Two systems, never a services grid.
    expect(out).not.toMatch(/Cloud Solutions|Custom Software|Business Automation|Advanced Security|خدماتنا/)
  })

  it('has exactly one h1, one solid primary action per band (hero and closing), and ends on the trial rule with the plan prices and a solid action', () => {
    const out = html(<HomeView content={DEFAULT_HOME} catalog={ready} />)
    expect(out.match(/<h1/g)).toHaveLength(1)
    expect(out).not.toContain('btn-on-accent')
    // Round-7 critic pass: one solid primary in the hero and one in the closing band (the final call is filled);
    // the glowing outline button stays in the hero only.
    const start = out.indexOf('id="home-start"')
    expect(out.slice(0, start).match(/btn-primary/g)).toHaveLength(1)
    expect(out.slice(start).match(/btn-primary/g)).toHaveLength(1)
    expect(out.slice(start)).not.toContain('btn-glow')
    const closing = out.slice(out.indexOf('id="home-start"'))
    expect(closing).toContain('تجربة 14 يوم، من غير بيانات دفع.')
    expect(closing).toContain('id="home-plans"')
    expect(closing).toMatch(/<span class="numeral">499<\/span>/)
    // Without a catalog the rule is said without a number.
    const bare = html(<HomeView content={DEFAULT_HOME} catalog={null} />)
    expect(bare).toContain('التجربة المجانية من غير بيانات دفع.')
    expect(bare).not.toMatch(/تجربة \d/)
  })

  it('renders the preview without live sections or a main landmark', () => {
    const out = html(<HomeView content={DEFAULT_HOME} preview />)
    expect(out.startsWith('<div class="home home-preview">')).toBe(true)
    expect(out).not.toContain('<main')
    expect(out).toContain('tabindex="-1"')
  })

  it('uses native details for the FAQ and hides it when there are fewer than four items', () => {
    const item = (n: number) => ({ question: `سؤال ${n}؟`, answer: ['إجابة.'] })
    const out = html(<HomeFaq content={{ title: 'أسئلة شائعة', items: [1, 2, 3, 4].map(item) }} />)
    expect(out).toContain('<details><summary>سؤال 1؟</summary><p>إجابة.</p></details>')
    expect(html(<HomeFaq content={{ title: 'أسئلة شائعة', items: [1, 2, 3].map(item) }} />)).toBe('')
    expect(html(<HomeFaq content={{ title: 'أسئلة شائعة', items: [] }} />)).toBe('')
  })
})

describe('plans', () => {
  it('draws one column per plan with a numeral price, the trial length in words and worded rows', () => {
    const out = html(<PlanColumns product={stark} plans={[basic, pro]} />)
    expect(out.match(/<li class="web-plan panel">/g)).toHaveLength(2)
    expect(out).toContain('data-count="2"')
    expect(out).toContain('499')
    expect(out).toContain('1,299')
    expect(out).toContain('/ شهر')
    expect(out).toContain('14 يوم تجربة مجانية')
    expect(out).not.toContain('day-ruler')
    expect(out).toContain('من غير حد أقصى')
    expect(out).toContain('غير متاحة')
    expect(out).toContain('متاحة')
    // No primary button inside the columns: the page keeps a single primary action.
    expect(out).not.toContain('btn-primary')
    expect(out.match(/class="btn"/g)).toHaveLength(2)
    expect(out).toContain('ابدأ تجربة 14 يوم')
    expectClean(out)
  })

  it('writes a plain sentence instead of a ruler or a button for a plan without a trial', () => {
    const out = html(<PlanColumns product={stark} plans={[{ ...basic, trialDays: 0 } as PublicPlan]} />)
    expect(out).toContain('من غير تجربة مجانية')
    expect(out).not.toContain('class="btn"')
    expect(out).not.toContain('register')
  })

  it('survives a damaged plan without printing a broken value', () => {
    const broken = { ...basic, price: { amountMinor: Number.NaN, currency: 'EGP', billingPeriod: 'monthly' }, limits: null, features: null } as unknown as PublicPlan
    expectClean(html(<PlanColumns product={stark} plans={[broken]} />))
  })

  it('compares plans in a real table with words in the cells', () => {
    const out = html(<PlanCompare product={stark} plans={[basic, pro]} />)
    expect(out).toContain('<table')
    expect(out).toContain('مقارنة باقات STARK')
    expect(out).toContain('من غير حد أقصى')
    expect(out).toContain('غير متاحة')
    expect(out).not.toContain('btn-primary')
    expect(compareRows(stark, [basic, pro]).map((row) => row.key)).toEqual(['activity', 'price', 'trial', 'limit:users', 'feature:api_access', 'action'])
    expectClean(out)
  })

  it('lists systems as panels with a real starting price and no sign-up path for coming-soon systems', () => {
    const out = html(<SystemsIndex products={[stark, caprina]} plansByProduct={{ stark: [basic, pro] }} />)
    // The available system is the one full-width offer; the coming-soon one is a slim strip below it.
    expect(out.match(/<li class="web-offer panel panel-holo"/g)).toHaveLength(1)
    expect(out.match(/<li class="web-soon"/g)).toHaveLength(1)
    expect(out.indexOf('class="web-offers"')).toBeLessThan(out.indexOf('class="web-soon-list"'))
    // Only the available system links to plans; the coming-soon one says so and nothing more: no link at all.
    expect(out.match(/href="\/plans\?product=/g)).toHaveLength(1)
    const soon = out.slice(out.indexOf('data-status="coming_soon"'))
    expect(soon).toContain('لسه مش متاح الاشتراك فيه.')
    expect(soon).not.toContain('الباقات من')
    expect(soon).not.toContain('<a ')
    expect(out).not.toContain('/systems/caprina')
    const offer = out.slice(0, out.indexOf('class="web-soon-list"'))
    expect(offer).toContain('href="/systems/stark"')
    expect(offer.replace(/<[^>]+>/g, '')).toContain('تجربة مجانية14 يوم، من غير بيانات دفع')
    expect(out).toContain('499')
    expect(out).toContain('قريباً')
    expect(out).not.toContain('product=caprina')
    expectClean(out)
  })
})

describe('info and auth pages', () => {
  it('lays the FAQ out with native details and legal text as numbered clauses', () => {
    const faq = html(<PageView pageKey="faq" content={{ title: 'الأسئلة الشائعة', items: [{ question: 'سؤال؟', answer: ['إجابة.'] }] }} />)
    expect(faq).toContain('<details open=""><summary>سؤال؟</summary>')
    expect(faq.match(/<h1/g)).toHaveLength(1)
    const terms = html(<PageView pageKey="terms" content={{ title: 'الشروط', updatedOn: '2026-11-01', sections: [{ heading: 'الاستخدام', paragraphs: ['نص.'] }] }} />)
    expect(terms).toMatch(/<h2><span class="info-clause-no" aria-hidden="true">1<\/span>الاستخدام<\/h2>/)
    expect(terms.match(/<h1/g)).toHaveLength(1)
    expect(terms).toContain('آخر تحديث')
    expectClean(faq)
    expectClean(terms)
  })

  it('says a page is unpublished instead of inventing text, and survives a bad date', () => {
    const unpublished = html(<PageView pageKey="privacy" content={null} />)
    expect(unpublished).toContain('لسه ما اتنشرتش')
    // تحت الجملة طرق لصفحات موجودة، مش لوح فاضي.
    expect(unpublished.match(/class="web-route panel panel-holo"/g)).toHaveLength(3)
    expect(unpublished.match(/<h1/g)).toHaveLength(1)
    expectClean(unpublished)
    const out = html(<PageView pageKey="terms" content={{ title: 'الشروط', updatedOn: 'x', sections: [] }} />)
    expectClean(out)
  })

  it('splits the account screens: the form in a panel, and a decorative image beside it that readers skip', () => {
    const out = html(
      <AuthLayout title="تسجيل الدخول" text="ادخل ببريدك وكلمة السر." scene="login">
        <form />
      </AuthLayout>,
    )
    expect(out.startsWith('<main class="auth"><div class="auth-panel"><div class="auth-card panel"><header class="auth-head"><h1>تسجيل الدخول</h1><p class="auth-text">ادخل ببريدك وكلمة السر.</p></header><div class="auth-body"><form></form></div></div></div>')).toBe(true)
    expect(out).toContain('<div class="auth-scene band-dark" aria-hidden="true">')
    expect(out).toMatch(/<img class="auth-scene-img"[^>]*alt=""[^>]*loading="lazy"/)
    expect(out).not.toContain('<canvas')
    expect(out.match(/<h1/g)).toHaveLength(1)
    expect(html(<AuthLayout title="راجع بريدك">x</AuthLayout>)).not.toContain('auth-text')
    expectClean(out)
  })
})

describe('round-7 critic pass: public fixes', () => {
  it('ends short pages on a closing band with one solid action, no heading of its own and no numbers', () => {
    const out = html(<SiteClosing />)
    expect(out.match(/btn-primary/g)).toHaveLength(1)
    expect(out).toContain('href="/plans"')
    expect(out).toContain('href="/trial"')
    expect(out).not.toMatch(/<h[1-6]/)
    expect(out).not.toMatch(/\d/)
    expectClean(out)
  })

  it('treats an address on a reserved example domain as not set, and hides empty contact rows', () => {
    expect(isPlaceholderEmail('support@axor.example')).toBe(true)
    expect(isPlaceholderEmail('a@example.com')).toBe(true)
    expect(isPlaceholderEmail('a@mail.test')).toBe(true)
    expect(isPlaceholderEmail('support@axor.io')).toBe(false)
    expect(isPlaceholderEmail('team@examples.co')).toBe(false)
    expect(isPlaceholderEmail(null)).toBe(false)
    const out = html(<PageView pageKey="contact" content={{ title: 'تواصل معنا', intro: 'ابعت لنا.', email: 'support@axor.example', details: [{ label: 'ساعات العمل', value: ' ' }] }} />)
    expect(out).not.toContain('axor.example')
    expect(out).not.toContain('mailto:')
    expect(out).not.toContain('ساعات العمل')
    // من غير بيانات تواصل: مفيش جملة «لسه» ولا لوح فاضي، الطرق الموجودة بس.
    expect(out).not.toContain('لسه')
    expect(out).not.toContain('info-cards')
    expect(out.match(/class="web-route panel panel-holo" href="([^"]+)"/g)?.map((m) => m.slice(m.indexOf('href='))))
      .toEqual(['href="/plans"', 'href="/trial"', 'href="/app#/login"'])
    expectClean(out)
  })

  it('shows configured contact details, links the FAQ only when it is published, and treats an unpublished contact page the same way', () => {
    const set = html(
      <PageView pageKey="contact" faqPublished content={{ title: 'تواصل معنا', intro: 'ابعت لنا.', email: 'support@axor.io', details: [{ label: 'ساعات العمل', value: 'من الأحد للخميس' }] }} />,
    )
    expect(set).toContain('href="mailto:support@axor.io"')
    expect(set).toContain('ساعات العمل')
    expect(set).toContain('ابعت لنا.')
    expect(set).toContain('class="web-route panel panel-holo" href="/faq"')
    const none = html(<PageView pageKey="contact" content={null} />)
    expect(none).not.toContain('لسه')
    expect(none).not.toContain('href="/faq"')
    expect(none.match(/class="web-route panel panel-holo"/g)).toHaveLength(3)
    expect(none.match(/<h1/g)).toHaveLength(1)
    expectClean(none)
  })

  it('makes a short FAQ look finished: first answer open, and a side panel of real routes with no numbers', () => {
    const two = html(<PageView pageKey="faq" content={{ title: 'الأسئلة الشائعة', items: [{ question: 'س1؟', answer: ['ج1.'] }, { question: 'س2؟', answer: ['ج2.'] }] }} />)
    expect(two.match(/<details open="">/g)).toHaveLength(1)
    expect(two).toContain('<aside class="info-faq-side panel panel-holo" aria-labelledby="faq-more-title">')
    const side = two.slice(two.indexOf('<aside'))
    expect(side.match(/class="web-route" href="/g)).toHaveLength(3)
    expect(side.replace(/<[^>]+>/g, '')).not.toMatch(/\d/)
    const many = html(<PageView pageKey="faq" content={{ title: 'الأسئلة الشائعة', items: [1, 2, 3, 4].map((n) => ({ question: `س${n}؟`, answer: ['ج.'] })) }} />)
    expect(many).not.toContain('<details open')
    expectClean(two)
  })

  it('marks compare features with an icon and keeps the word, and gives plan rows real buttons with catalog facts only', () => {
    const cells = html(<PlanCompare product={stark} plans={[basic, pro]} />)
    expect(cells).toMatch(/class="web-state web-on"><svg[^>]*aria-hidden="true"/)
    expect(cells).toMatch(/class="web-state web-off"><svg[^>]*aria-hidden="true"/)
    const list = html(<PlanList product={stark} plans={[basic, pro]} />)
    expect(list.match(/class="btn btn-small"/g)).toHaveLength(2)
    expect(list).toContain('web-planlist-facts')
    expectClean(list)
    // The systems index on inner pages keeps one solid action; card actions are buttons, not underlined text.
    const index = html(<SystemsIndex products={[stark, caprina]} plansByProduct={{ stark: [basic, pro] }} />)
    expect(index.match(/btn-primary/g)).toHaveLength(1)
    expect(index).not.toContain('text-link')
  })
})
