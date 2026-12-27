// بيانات الـ <head> لكل صفحة عامة (ADR-0055): العنوان، الوصف، canonical، robots، بطاقات المشاركة، وJSON-LD.
// دوال نقية: نفس الكود بيكتب الـ HTML وقت الـ build (prerender) وبيحدّث الـ <head> في المتصفح مع التنقل.
// قاعدة المشروع: مفيش حاجة مخترعة. السعر في JSON-LD من الكتالوج العام بس، والأسئلة من الصفحة المنشورة بس،
// ومفيش تقييمات ولا مراجعات ولا أرقام عملاء.

import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { DEFAULT_HOME, readHomeContent } from './home-content.ts'
import { currencyExponent, minorToMajorString } from './money.ts'
import { PAGE_LABELS, isPageKey, readPageContent } from './page-content.ts'
import type { FaqContent, PageKey } from './page-content.ts'
import { planName } from './plan-labels.ts'
import { findVisibleProduct, isSubscribable, planActivityName } from './public-catalog.ts'
import type { SiteConfig } from './site-config.ts'
import { MARKETING_PATHS, isWorldRoute, systemPath } from './site-routes.ts'
import type { MarketingMatch } from './site-routes.ts'
import { applyTexts, readTexts } from './site-texts.ts'
import { WORLD_KEY_OF_ROUTE, WORLD_META } from './world-meta.ts'

export const BRAND = 'AXOR'
/** صورة المشاركة (1200×630) معمولة من علامة AXOR نفسها: `frontend/public/images/brand/`. */
export const SHARE_IMAGE = { path: '/images/brand/axor-share-1200x630.png', width: 1200, height: 630, alt: 'علامة AXOR' } as const
/** شعار المؤسسة في JSON-LD (مربع 512). */
export const LOGO_PATH = '/images/brand/axor-logo-512.png'

/** البيانات اللي الـ head ممكن يتبني منها. أي جزء ناقص = الـ head بيتبني من غيره. */
export interface SeoData {
  catalog?: { products: readonly PublicProduct[]; plansByProduct: Readonly<Record<string, readonly PublicPlan[]>> } | undefined
  home?: { content: unknown } | undefined
  pages?: Partial<Record<PageKey, { content: unknown }>> | undefined
  /** نصوص الموقع المتعدّلة (ADR-0061): عنوان ووصف كل صفحة ممكن يتغيّروا من اللوحة. */
  texts?: { content: unknown } | undefined
}

export interface PageHead {
  title: string
  description: string
  /** العنوان الأساسي الكامل، أو null لو عنوان الموقع مش متحدد أو الصفحة مالهاش (404). */
  canonical: string | null
  robots: 'index,follow' | 'noindex'
  ogTitle: string
  /** الرابط الكامل لصورة المشاركة، أو null لو عنوان الموقع مش متحدد. */
  image: string | null
  /** كائنات JSON-LD. فاضية لو عنوان الموقع مش متحدد (الروابط جواها لازم تكون كاملة). */
  jsonLd: Array<Record<string, unknown>>
}

const HOME_TITLE = `${BRAND}: ${DEFAULT_HOME.hero.title}`
const HOME_DESCRIPTION = `${BRAND} منصة واحدة لحساب شركتك واشتراكاتها في الأنظمة. ${DEFAULT_HOME.hero.lead}`

/** عنوان ووصف كل صفحة لمحركات البحث والمشاركة (`seo.*` في «نصوص الصفحات»). عوالم AXOR في `WORLD_META` (`worldSeo.*`). */
export const SEO_TEXT: Readonly<Record<'home', { title: string; description: string }>> &
  Readonly<Record<'systems' | 'plans' | 'trial' | PageKey, { label: string; description: string }>> = {
  home: { title: HOME_TITLE, description: HOME_DESCRIPTION },
  systems: { label: 'أنظمة إدارة الشركات', description: `أنظمة ${BRAND} المتاحة واللي جاية قريب. كل نظام ليه باقاته وتجربته المجانية، وكلهم تحت حساب شركتك.` },
  plans: { label: 'الباقات والأسعار', description: `باقات أنظمة ${BRAND}: السعر والحدود والميزات في جدول مقارنة واحد قبل ما تسجّل. اختار باقة وابدأ تجربتها المجانية من غير بيانات دفع.` },
  trial: { label: 'التجربة المجانية', description: `شروط التجربة المجانية على ${BRAND}: إزاي تبدأ، مدة التجربة لكل باقة، وإيه اللي بيحصل لما المدة تخلص.` },
  faq: { label: PAGE_LABELS.faq, description: `الأسئلة الشائعة عن منصة ${BRAND} وإجاباتها.` },
  contact: { label: PAGE_LABELS.contact, description: `طرق التواصل مع فريق ${BRAND}.` },
  terms: { label: PAGE_LABELS.terms, description: `الشروط والأحكام لاستخدام منصة ${BRAND}.` },
  privacy: { label: PAGE_LABELS.privacy, description: `سياسة الخصوصية لمنصة ${BRAND}.` },
}

const withBrand = (page: string) => `${page} | ${BRAND}`

/** الوصف في سطر واحد وبحد أقصى 160 حرف (بيتقص عند آخر كلمة كاملة). */
export function clampDescription(text: string, max = 160): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line
  const cut = line.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s،,.:؛]+$/, '')}…`
}

function publishedFaq(data: SeoData): FaqContent | null {
  const stored = data.pages?.faq
  return stored === undefined ? null : readPageContent('faq', stored.content)
}

/**
 * هل الصفحة دي اترسمت بمحتواها الحقيقي؟ القاعدة واحدة: اللي يتفهرس هو اللي الـ HTML بتاعه فيه المحتوى فعلاً.
 * الرئيسية محتاجة محتوى الرئيسية، والأنظمة والباقات والتجربة محتاجين الكتالوج، وصفحة النظام محتاجة النظام
 * نفسه في الكتالوج، وصفحات المعلومات (أسئلة، تواصل، شروط، خصوصية) محتاجة الصفحة تكون منشورة. من غير كده
 * الصفحة هيكل تحميل أو «لسه ما اتنشرتش» أو «النظام مش موجود»: noindex وبرّه الـ sitemap.
 */
export function hasKnownContent(match: MarketingMatch, data: SeoData): boolean {
  if (match.route === 'home') return data.home !== undefined
  if (match.route === 'system') return data.catalog !== undefined && findVisibleProduct(data.catalog.products, match.code) !== null
  if (isPageKey(match.route)) {
    const stored = data.pages?.[match.route]
    return stored !== undefined && readPageContent(match.route, stored.content) !== null
  }
  // صفحات «عالم AXOR»: طول ما نصها مسودة (مستني تأكيد صاحب المشروع) ما تتفهرسش، حتى لو الكتالوج معروف.
  if (isWorldRoute(match.route)) return data.catalog !== undefined && !WORLD_META[WORLD_KEY_OF_ROUTE[match.route]].draft
  return data.catalog !== undefined
}

/** المسار الأساسي للصفحة (من غير فلاتر الاستعلام). */
export function canonicalPath(match: MarketingMatch): string {
  return match.route === 'system' ? systemPath(match.code ?? '') : MARKETING_PATHS[match.route]
}

interface Crumb {
  name: string
  path: string
}

function breadcrumb(origin: string, crumbs: readonly Crumb[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, name: crumb.name, item: origin + crumb.path })),
  }
}

const HOME_CRUMB: Crumb = { name: 'الرئيسية', path: '/' }

const DURATION: Readonly<Record<string, string>> = { monthly: 'P1M', yearly: 'P1Y' }

/**
 * Product + Offer لنظام متاح الاشتراك فيه، من أسعار الكتالوج العام بس. null لو مفيش باقة بسعر سليم. من غير
 * تقييم ولا مراجعات ولا وصف ولا صورة: مفيش منهم حاجة حقيقية لسه (docs/seo/README.md).
 */
export function productJsonLd(origin: string, product: PublicProduct, plans: readonly PublicPlan[]): Record<string, unknown> | null {
  if (!isSubscribable(product)) return null
  const url = origin + systemPath(product.code)
  const offers = plans
    .filter((plan) => Number.isSafeInteger(plan.price?.amountMinor) && plan.price.amountMinor >= 0 && /^[A-Z]{3}$/.test(plan.price.currency))
    .map((plan) => {
      const price = minorToMajorString(plan.price.amountMinor, currencyExponent(plan.price.currency))
      const duration = Object.hasOwn(DURATION, plan.price.billingPeriod) ? DURATION[plan.price.billingPeriod] : undefined
      return {
        '@type': 'Offer',
        name: `${planName(plan.code).text} (${planActivityName(product, plan)})`,
        price,
        priceCurrency: plan.price.currency,
        url,
        ...(duration === undefined
          ? {}
          : { priceSpecification: { '@type': 'UnitPriceSpecification', price, priceCurrency: plan.price.currency, billingDuration: duration } }),
      }
    })
  if (offers.length === 0) return null
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url,
    brand: { '@type': 'Brand', name: BRAND },
    offers,
  }
}

/** FAQPage من الأسئلة المنشورة بس. */
export function faqJsonLd(content: FaqContent): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: content.items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer.join('\n') },
    })),
  }
}

function organizationJsonLd(origin: string): Record<string, unknown> {
  return { '@context': 'https://schema.org', '@type': 'Organization', name: BRAND, url: `${origin}/`, logo: origin + LOGO_PATH }
}

function websiteJsonLd(origin: string): Record<string, unknown> {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name: BRAND, url: `${origin}/`, inLanguage: 'ar' }
}

/** head صفحة 404 (وأي مسار مش معروف): دايماً noindex، ومن غير canonical. */
export function notFoundHead(config: SiteConfig): PageHead {
  return {
    title: withBrand('الصفحة مش موجودة'),
    description: `الصفحة دي مش موجودة على ${BRAND}.`,
    canonical: null,
    robots: 'noindex',
    ogTitle: withBrand('الصفحة مش موجودة'),
    image: config.origin === null ? null : config.origin + SHARE_IMAGE.path,
    jsonLd: [],
  }
}

/**
 * head الهيكل العام لصفحة نظام مالهاش HTML جاهز (`_system.html`): الملف ده بيتبعت لأي كود نظام، فمالوش عنوان
 * أساسي ولا JSON-LD، ودايماً noindex. المتصفح بيحدّث الـ head بعد ما الكتالوج يتحمّل.
 */
export function systemShellHead(config: SiteConfig): PageHead {
  return { ...headFor({ route: 'system', code: null }, {}, config), canonical: null, robots: 'noindex', jsonLd: [] }
}

/** head صفحة عامة. `data` اللي معروف من الكتالوج ومحتوى الموقع (ممكن يكون فاضي). */
export function headFor(match: MarketingMatch, data: SeoData, config: SiteConfig): PageHead {
  const { origin } = config
  const path = canonicalPath(match)
  const known = hasKnownContent(match, data)
  const jsonLd: Array<Record<string, unknown>> = []
  let title: string
  let ogTitle: string
  let description: string
  const { values } = readTexts(data.texts?.content)
  const heads = applyTexts(SEO_TEXT, 'seo', values)
  const worldMeta = applyTexts(WORLD_META, 'worldSeo', values)

  if (match.route === 'home') {
    const hero = data.home === undefined ? null : readHomeContent(data.home.content).hero
    // عنوان ووصف متعدّلين من «نصوص الصفحات» ليهم الأولوية على اللي جاي من الهيرو.
    title = values['seo.home.title'] ?? (hero === null ? HOME_TITLE : `${BRAND}: ${hero.title}`)
    ogTitle = title
    description = values['seo.home.description'] ?? (hero === null ? HOME_DESCRIPTION : `${BRAND}: ${hero.lead}`)
    if (origin !== null) jsonLd.push(organizationJsonLd(origin), websiteJsonLd(origin))
  } else if (match.route === 'system') {
    const product = data.catalog === undefined ? null : findVisibleProduct(data.catalog.products, match.code)
    if (product === null) {
      title = withBrand('تفاصيل النظام')
      description = `تفاصيل نظام على منصة ${BRAND}: أنشطته وباقاته ومدة التجربة المجانية.`
    } else {
      const open = isSubscribable(product)
      title = withBrand(open ? `${product.name}: الباقات والتجربة المجانية` : `${product.name}: قريباً`)
      description = open
        ? `${product.name} على منصة ${BRAND}: أنشطته وباقاته ومدة التجربة المجانية لكل باقة، من غير بيانات دفع.`
        : `${product.name} نظام جاي قريب على منصة ${BRAND}. الاشتراك فيه لسه مش متاح.`
      if (origin !== null) {
        jsonLd.push(breadcrumb(origin, [HOME_CRUMB, { name: heads.systems.label, path: MARKETING_PATHS.systems }, { name: product.name, path }]))
        const offer = productJsonLd(origin, product, data.catalog?.plansByProduct[product.code] ?? [])
        if (offer !== null) jsonLd.push(offer)
      }
    }
    ogTitle = title
  } else if (isWorldRoute(match.route)) {
    const meta = worldMeta[WORLD_KEY_OF_ROUTE[match.route]]
    title = meta.title.includes(BRAND) ? meta.title : withBrand(meta.title)
    ogTitle = title
    description = meta.description
    if (origin !== null && known) {
      const hub = { name: worldMeta.hub.nav, path: MARKETING_PATHS.world }
      jsonLd.push(breadcrumb(origin, match.route === 'world' ? [HOME_CRUMB, hub] : [HOME_CRUMB, hub, { name: meta.nav, path }]))
    }
  } else {
    const fixed = heads[match.route]
    title = withBrand(fixed.label)
    ogTitle = title
    description = fixed.description
    if (origin !== null && known) {
      jsonLd.push(breadcrumb(origin, [HOME_CRUMB, { name: fixed.label, path }]))
      const faq = match.route === 'faq' ? publishedFaq(data) : null
      if (faq !== null) jsonLd.push(faqJsonLd(faq))
    }
  }

  return {
    title,
    description: clampDescription(description),
    canonical: origin === null ? null : origin + path,
    robots: config.indexing && known ? 'index,follow' : 'noindex',
    ogTitle,
    image: origin === null ? null : origin + SHARE_IMAGE.path,
    jsonLd,
  }
}

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)

/**
 * JSON جوه `<script type="application/ld+json">` أو `application/json`: `<` و`>` و`&` وفواصل الأسطر الخاصة
 * بتتكتب كـ `\uXXXX`، فالنص عمره ما يقفل الـ script ولا يفتح تعليق HTML مهما كان المحتوى.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

/** وسوم الـ <head> الخاصة بالصفحة كنص HTML (للـ prerender). كل قيمة بتتهرّب. */
export function headHtml(head: PageHead): string {
  const meta = (attr: 'name' | 'property', key: string, content: string) => `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`
  const lines = [
    `<title>${escapeHtml(head.title)}</title>`,
    meta('name', 'description', head.description),
    meta('name', 'robots', head.robots),
    ...(head.canonical === null ? [] : [`<link rel="canonical" href="${escapeHtml(head.canonical)}" />`]),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', BRAND),
    meta('property', 'og:locale', 'ar_EG'),
    meta('property', 'og:title', head.ogTitle),
    meta('property', 'og:description', head.description),
    ...(head.canonical === null ? [] : [meta('property', 'og:url', head.canonical)]),
    ...(head.image === null
      ? []
      : [
          meta('property', 'og:image', head.image),
          meta('property', 'og:image:width', String(SHARE_IMAGE.width)),
          meta('property', 'og:image:height', String(SHARE_IMAGE.height)),
          meta('property', 'og:image:alt', SHARE_IMAGE.alt),
        ]),
    meta('name', 'twitter:card', head.image === null ? 'summary' : 'summary_large_image'),
    meta('name', 'twitter:title', head.ogTitle),
    meta('name', 'twitter:description', head.description),
    ...(head.image === null ? [] : [meta('name', 'twitter:image', head.image), meta('name', 'twitter:image:alt', SHARE_IMAGE.alt)]),
    ...head.jsonLd.map((item) => `<script type="application/ld+json">${jsonForScript(item)}</script>`),
  ]
  return lines.join('\n    ')
}

/**
 * بيحدّث الـ <head> في المتصفح بعد تنقل من غير إعادة تحميل: العنوان والوصف وrobots وcanonical وبطاقات
 * المشاركة. بلوكات JSON-LD بتاعة الصفحة اللي فاتت بتتشال (محركات البحث بتقرا كل صفحة من الـ HTML بتاعها).
 */
export function applyHead(doc: Document, head: PageHead, removeJsonLd: boolean): void {
  doc.title = head.title
  const set = (selector: string, value: string | null, create?: () => HTMLElement) => {
    let element: Element | null = doc.head.querySelector(selector)
    if (value === null) {
      element?.remove()
      return
    }
    if (element === null) {
      if (create === undefined) return
      element = doc.head.appendChild(create())
    }
    element.setAttribute(element.tagName === 'LINK' ? 'href' : 'content', value)
  }
  const canonicalLink = () => {
    const link = doc.createElement('link')
    link.rel = 'canonical'
    return link
  }
  const ogUrl = () => {
    const meta = doc.createElement('meta')
    meta.setAttribute('property', 'og:url')
    return meta
  }
  set('meta[name="description"]', head.description)
  set('meta[name="robots"]', head.robots)
  set('link[rel="canonical"]', head.canonical, canonicalLink)
  set('meta[property="og:title"]', head.ogTitle)
  set('meta[property="og:description"]', head.description)
  set('meta[property="og:url"]', head.canonical, ogUrl)
  set('meta[name="twitter:title"]', head.ogTitle)
  set('meta[name="twitter:description"]', head.description)
  if (removeJsonLd) for (const block of doc.head.querySelectorAll('script[type="application/ld+json"]')) block.remove()
}
