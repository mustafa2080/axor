import { StrictMode, createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { PAGE_KEYS } from './lib/page-content.ts'
import { visibleProducts } from './lib/public-catalog.ts'
import { canonicalPath, headFor, headHtml, jsonForScript, notFoundHead, systemShellHead } from './lib/seo.ts'
import type { SeoData } from './lib/seo.ts'
import { buildRobotsTxt, buildSitemapXml } from './lib/seo-files.ts'
import { SITE_CONFIG } from './lib/site-config.ts'
import type { SiteConfig } from './lib/site-config.ts'
import { setServerLocation } from './lib/site-location.ts'
import { MARKETING_PATHS, STATIC_MARKETING_ROUTES, isWorldRoute, matchMarketingPath, pageFileOf, systemPath } from './lib/site-routes.ts'
import type { MarketingMatch } from './lib/site-routes.ts'
import { SiteApp } from './public/SiteApp.tsx'
import { PRELOAD_ELEMENT_ID, setPreload } from './public/preload.ts'
import type { Preload } from './public/preload.ts'
import WorldPage from './public/world/WorldPage.tsx'
import { registerWorldPage } from './public/world/world-registry.ts'

// صفحات العوالم lazy في المتصفح؛ هنا بتتسجّل مباشرة عشان تترسم كاملة في الـ HTML الجاهز.
registerWorldPage(WorldPage)

// مدخل الـ prerender (ADR-0055): بيتبني كـ bundle لـ Node (`vite build --ssr`) و`scripts/prerender.mjs` بينادي
// عليه بعد الـ build عشان يكتب HTML جاهز لكل صفحة عامة. مفيش DOM هنا ولا شبكة: البيانات بتيجي من السكربت.

export { PAGE_KEYS, SITE_CONFIG, buildRobotsTxt, buildSitemapXml }

export interface RenderedPage {
  /** المسار الأساسي (`/plans`)، أو null لصفحة 404 والهيكل العام لصفحة النظام. */
  path: string | null
  /** اسم الملف جوه dist (`plans.html`). */
  file: string
  /** وسوم الـ <head> الخاصة بالصفحة. */
  head: string
  /** محتوى `<div id="root">`. */
  body: string
  /** بلوك بيانات الصفحة (JSON) للـ hydration، أو '' لو الصفحة اترسمت من غير بيانات. */
  preload: string
  /** هل الصفحة تتحط في الـ sitemap؟ (فهرستها مسموحة ومحتواها معروف). */
  indexable: boolean
}

/** الجزء من البيانات اللي الصفحة دي بترسم منه بس، عشان الـ HTML ما يشيلش بيانات صفحات تانية. */
function preloadFor(match: MarketingMatch | null, data: Preload): Preload {
  if (match === null) return {}
  // نصوص الموقع واللوجو (ADR-0061) في كل صفحة: الشريط والـ footer وعنوان الصفحة بيترسموا منهم.
  const part: Preload = data.texts === undefined ? {} : { texts: data.texts }
  const catalogRoutes: ReadonlyArray<MarketingMatch['route']> = ['home', 'systems', 'system', 'plans', 'trial']
  if ((catalogRoutes.includes(match.route) || isWorldRoute(match.route)) && data.catalog !== undefined) part.catalog = data.catalog
  if (match.route === 'home') {
    if (data.home !== undefined) part.home = data.home
    if (data.pages?.faq !== undefined) part.pages = { faq: data.pages.faq }
  }
  const page = PAGE_KEYS.find((key) => key === match.route)
  if (page !== undefined && data.pages?.[page] !== undefined) part.pages = { [page]: data.pages[page] }
  return part
}

function renderPage(url: string, file: string, data: Preload, config: SiteConfig, shell = false): RenderedPage {
  const match = matchMarketingPath(url)
  const part = preloadFor(match, data)
  setPreload(part)
  setServerLocation(url)
  let body: string
  try {
    body = renderToString(createElement(StrictMode, null, createElement(SiteApp)))
  } finally {
    setServerLocation(null)
    setPreload({})
  }
  const seo: SeoData = part
  const head = match === null ? notFoundHead(config) : shell ? systemShellHead(config) : headFor(match, seo, config)
  const hasData = Object.keys(part).length > 0
  return {
    path: match === null || shell ? null : canonicalPath(match),
    file,
    head: headHtml(head),
    body,
    preload: hasData ? `<script type="application/json" id="${PRELOAD_ELEMENT_ID}">${jsonForScript(part)}</script>` : '',
    indexable: head.robots === 'index,follow',
  }
}

/** اسم ملف الهيكل العام لصفحة نظام مالهاش HTML جاهز (نظام اتضاف بعد الـ build، أو build من غير API). */
export const SYSTEM_SHELL_FILE = '_system.html'
export const NOT_FOUND_FILE = '404.html'

/**
 * كل صفحات الموقع العام كـ HTML. `data` اللي السكربت جابه من الـ API (أو `{}` من غير API: الصفحات بتترسم
 * بحالة التحميل، والمتصفح بيكمّل). صفحة لكل نظام معروض في الكتالوج، وهيكل عام لأي كود تاني، وصفحة 404.
 */
export function renderSite(data: Preload, config: SiteConfig = SITE_CONFIG): RenderedPage[] {
  const render = (url: string, file: string, pageData: Preload) => renderPage(url, file, pageData, config)
  const pages = STATIC_MARKETING_ROUTES.map((route) => render(MARKETING_PATHS[route], pageFileOf(route), data))
  for (const product of data.catalog === undefined ? [] : visibleProducts(data.catalog.products)) {
    pages.push(render(systemPath(product.code), `systems/${product.code}.html`, data))
  }
  // الهيكل العام: من غير بيانات (المتصفح بيجيب الكتالوج)، فالـ head بتاعه noindex.
  pages.push(renderPage(systemPath('0'), SYSTEM_SHELL_FILE, {}, config, true))
  pages.push(render('/404', NOT_FOUND_FILE, {}))
  return pages
}
