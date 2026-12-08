// عناوين الموقع (ADR-0055). الصفحات التسويقية العامة ليها مسارات حقيقية (`/plans`، `/systems/stark`) عشان
// محركات البحث تقراها وتتبني HTML جاهز وقت الـ build. التطبيق نفسه (الدخول والتسجيل ولوحة الشركة ولوحة
// الإدارة) فاضل على الـ hash تحت صفحة واحدة `noindex` هي `/app` (مثلاً `/app#/login`).
// دوال نقية من غير DOM عشان تتختبر وتشتغل وقت الـ build.

/** صفحة التطبيق: كل روابط الـ hash تحتها. */
export const APP_PATH = '/app'

/**
 * عوالم «عالم AXOR» (الجولة 7): المدخل وسبع صفحات تحته، كل واحدة بمسار حقيقي وHTML جاهز زي باقي الصفحات العامة.
 */
export type WorldRoute = 'world' | 'worldFuture' | 'worldAi' | 'worldBusiness' | 'worldLogistics' | 'worldOwner' | 'worldInnovation' | 'worldVision'

export type MarketingRoute = 'home' | 'systems' | 'system' | 'plans' | 'trial' | 'faq' | 'contact' | 'terms' | 'privacy' | WorldRoute

/** الصفحات التسويقية اللي مسارها ثابت. صفحة النظام مسارها `/systems/<كود>`. */
export type StaticMarketingRoute = Exclude<MarketingRoute, 'system'>

export const MARKETING_PATHS: Readonly<Record<StaticMarketingRoute, string>> = {
  home: '/',
  systems: '/systems',
  plans: '/plans',
  trial: '/trial',
  faq: '/faq',
  contact: '/contact',
  terms: '/terms',
  privacy: '/privacy',
  world: '/world',
  worldFuture: '/world/future',
  worldAi: '/world/ai',
  worldBusiness: '/world/business',
  worldLogistics: '/world/business/logistics',
  worldOwner: '/world/business/owner',
  worldInnovation: '/world/innovation',
  worldVision: '/world/vision',
}

/** مسارات العوالم بترتيب الجولة (المدخل الأول). */
export const WORLD_ROUTES: readonly WorldRoute[] = ['world', 'worldFuture', 'worldAi', 'worldBusiness', 'worldLogistics', 'worldOwner', 'worldInnovation', 'worldVision']

export function isWorldRoute(route: MarketingRoute): route is WorldRoute {
  return (WORLD_ROUTES as readonly string[]).includes(route)
}

/** اسم ملف الـ HTML الجاهز لصفحة ثابتة جوه dist: `/` ← `index.html`، `/plans` ← `plans.html`، `/world/ai` ← `world/ai.html`. */
export function pageFileOf(route: StaticMarketingRoute): string {
  const path = MARKETING_PATHS[route]
  return path === '/' ? 'index.html' : `${path.slice(1)}.html`
}

export const STATIC_MARKETING_ROUTES = Object.keys(MARKETING_PATHS) as StaticMarketingRoute[]

// نفس شكل الأكواد اللي الخادم بيقبله (plan-choice.ts).
const CODE = /^[a-z0-9][a-z0-9_-]{0,49}$/

const ROUTE_OF_PATH = new Map<string, StaticMarketingRoute>(STATIC_MARKETING_ROUTES.map((route) => [MARKETING_PATHS[route], route]))

export interface MarketingMatch {
  route: MarketingRoute
  /** كود النظام لصفحة `/systems/<كود>`، وإلا null. */
  code: string | null
}

/** المسار من غير الـ query والـ hash: '/plans?product=x#y' ← '/plans'. */
export function pathOf(url: string): string {
  const end = url.search(/[?#]/)
  return end === -1 ? url : url.slice(0, end)
}

/** الـ query من عنوان ('?a=b' أو ''): '/plans?product=x#y' ← '?product=x'. */
export function searchOf(url: string): string {
  const start = url.indexOf('?')
  if (start === -1) return ''
  const hash = url.indexOf('#', start)
  return hash === -1 ? url.slice(start) : url.slice(start, hash)
}

/**
 * الصفحة التسويقية لمسار، أو null لو المسار مش معروف (= 404). الشرطة في الآخر مقبولة (`/plans/`)، والخادم
 * بيحوّلها للشكل الأساسي. المطابقة تامة: `/plans-x` و`/systems/a/b` مش صفحات.
 */
export function matchMarketingPath(pathname: string): MarketingMatch | null {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  const fixed = ROUTE_OF_PATH.get(path === '' ? '/' : path)
  if (fixed !== undefined) return { route: fixed, code: null }
  if (path.startsWith('/systems/')) {
    const code = path.slice('/systems/'.length)
    return CODE.test(code) ? { route: 'system', code } : null
  }
  return null
}

/** رابط جوه التطبيق من أي صفحة في الموقع: appHref('#/login') ← '/app#/login'. */
export function appHref(hash: string): string {
  return `${APP_PATH}${hash}`
}

/** رابط صفحة نظام، ومعاه نشاط لو اتحدد. */
export function systemPath(code: string, activity: string | null = null): string {
  const base = `/systems/${encodeURIComponent(code)}`
  return activity === null ? base : `${base}?${new URLSearchParams({ activity }).toString()}`
}

const HASH_OF_MARKETING: Readonly<Record<string, StaticMarketingRoute>> = {
  '': 'home',
  '#': 'home',
  '#/': 'home',
  '#/systems': 'systems',
  '#/plans': 'plans',
  '#/trial': 'trial',
  '#/faq': 'faq',
  '#/contact': 'contact',
  '#/terms': 'terms',
  '#/privacy': 'privacy',
}

/**
 * العنوان الجديد لرابط hash قديم لصفحة تسويقية (`#/plans?product=stark` ← `/plans?product=stark`،
 * و`#/system?code=stark&activity=a` ← `/systems/stark?activity=a`)، أو null لو الـ hash مش صفحة تسويقية.
 * `#/system` من غير كود سليم بيروح لقائمة الأنظمة.
 */
export function marketingUrlOfHash(hash: string): string | null {
  const queryStart = hash.indexOf('?')
  const path = queryStart === -1 ? hash : hash.slice(0, queryStart)
  const params = new URLSearchParams(queryStart === -1 ? '' : hash.slice(queryStart + 1))
  if (path === '#/system') {
    const codes = params.getAll('code')
    const code = codes[0]
    if (codes.length !== 1 || code === undefined || !CODE.test(code)) return MARKETING_PATHS.systems
    params.delete('code')
    const rest = params.toString()
    return rest === '' ? systemPath(code) : `${systemPath(code)}?${rest}`
  }
  if (!Object.hasOwn(HASH_OF_MARKETING, path)) return null
  const route = HASH_OF_MARKETING[path]
  if (route === undefined) return null
  const query = params.toString()
  return query === '' ? MARKETING_PATHS[route] : `${MARKETING_PATHS[route]}?${query}`
}

// `#/plans` القديم ليه معنيين: صفحة الباقات للزائر، وإدارة الباقات لموظف المنصة. فبيروح للتطبيق، والتطبيق
// بيحوّل الزائر لـ `/plans`.
const LEGACY_DIRECT = /^#\/(systems|system|trial|faq|contact|terms|privacy)(\?|$)/

/**
 * رابط قديم على الصفحة الرئيسية (`/#/login`، `/#/faq`...): العنوان اللي يتحوّل له، أو null لو مفيش تحويل.
 * الصفحات التسويقية بتروح لمسارها، وأي حاجة تانية (دخول، تسجيل، روابط البريد، اللوحات) بتروح لـ `/app` بنفس
 * الـ hash، فالرمز اللي في رابط البريد بيفضل في الـ hash وما بيتبعتش للخادم. `public/legacy-links.js` بينفّذ
 * نفس القاعدة قبل أول رسم لروابط التطبيق، والاختبار بيقارن الاتنين.
 */
export function legacyRedirect(pathname: string, hash: string): string | null {
  if (pathname !== '/' || !hash.startsWith('#/') || hash.length <= 2) return null
  if (LEGACY_DIRECT.test(hash)) return marketingUrlOfHash(hash)
  return appHref(hash)
}
