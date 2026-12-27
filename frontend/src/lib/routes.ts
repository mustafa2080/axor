// الروابط (hash) اللي التطبيق (`/app`) بيعرفها. أي رابط غيرها = صفحة 404 بدل ما يتفتح شيء تاني بالصمت.
// الصفحات التسويقية ليها مسارات حقيقية في `site-routes.ts` (ADR-0055)؛ أسماؤها فاضلة هنا عشان الرابط القديم
// (`#/plans`) يتعرف ويتحوّل لمساره. دوال نقية عشان تتختبر من غير متصفح.

import { marketingUrlOfHash } from './site-routes.ts'

const HOME = new Set(['', '#', '#/'])
// روابط عامة (قبل الدخول). لو مستخدم مسجّل فتحها بيرجع للرئيسية بدل 404 (رابط تسويقي قديم مثلاً).
const PUBLIC = new Set([
  '#/login',
  '#/register',
  '#/plans',
  '#/systems',
  '#/system',
  '#/trial',
  '#/faq',
  '#/contact',
  '#/terms',
  '#/privacy',
  '#/forgot-password',
  '#/reset-password',
  '#/verify-email',
  '#/invitation',
])
const COMPANY = new Set(['#/start', '#/members', '#/profile', '#/activity', '#/tickets'])
const PLATFORM = new Set([
  '#/products',
  '#/plans',
  '#/subscriptions',
  '#/tenants',
  '#/audit',
  '#/site',
  '#/overview',
  // لوحة التحكم (الجولة 5): ملف الشركة، التجديدات وتقويمها وتوقعاتها، مستخدمو المنصة، الإعدادات.
  '#/company',
  '#/renewals',
  '#/calendar',
  '#/forecast',
  '#/staff',
  '#/settings',
  // طلبات الشركات والإعلانات (ADR-0066).
  '#/tickets',
  '#/announcements',
])

/** المسار من غير الـ query: '#/register?plan=x' ← '#/register'. */
export function hashPath(hash: string): string {
  return hash.split('?')[0] ?? ''
}

export function isKnownPublicHash(hash: string): boolean {
  const path = hashPath(hash)
  return HOME.has(path) || PUBLIC.has(path)
}

export type PublicRoute =
  | 'home'
  | 'login'
  | 'register'
  | 'plans'
  | 'systems'
  | 'system'
  | 'trial'
  | 'faq'
  | 'contact'
  | 'terms'
  | 'privacy'
  | 'forgot-password'
  | 'reset-password'
  | 'verify-email'
  | 'invitation'

// مسار الـ hash ← الصفحة. `#/system` بياخد الكود من الـ query (`?code=`) لأن الراوتر مطابقة تامة على مسارات ثابتة.
// الأسئلة الشائعة والتواصل والشروط والخصوصية نصوصها بتتكتب من لوحة الإدارة (ADR-0028): الصفحة موجودة،
// ولو ما اتنشرتش بتقول كده بدل ما تعرض نص مخترع.
const PUBLIC_ROUTES: Readonly<Record<string, PublicRoute>> = {
  '#/login': 'login',
  '#/register': 'register',
  '#/plans': 'plans',
  '#/systems': 'systems',
  '#/system': 'system',
  '#/trial': 'trial',
  '#/faq': 'faq',
  '#/contact': 'contact',
  '#/terms': 'terms',
  '#/privacy': 'privacy',
  '#/forgot-password': 'forgot-password',
  '#/reset-password': 'reset-password',
  '#/verify-email': 'verify-email',
  '#/invitation': 'invitation',
}

/**
 * أي صفحة عامة يعرضها الزائر (قبل الدخول) لرابط معروف: الرئيسية للرابط الفاضي و`#` و`#/`، وغير كده
 * بالمسار من غير الـ query. الروابط الغير معروفة بتتعرض 404 قبل ما نوصل هنا (`isKnownPublicHash`).
 */
export function publicRouteOf(hash: string): PublicRoute {
  // Object.hasOwn: عشان `#/constructor` و`#/__proto__` ما يرجّعوش حاجة من الـ prototype.
  const path = hashPath(hash)
  return Object.hasOwn(PUBLIC_ROUTES, path) ? (PUBLIC_ROUTES[path] ?? 'home') : 'home'
}

export function isKnownCompanyHash(hash: string): boolean {
  const path = hashPath(hash)
  return HOME.has(path) || PUBLIC.has(path) || COMPANY.has(path)
}

export function isKnownPlatformHash(hash: string): boolean {
  const path = hashPath(hash)
  return HOME.has(path) || PUBLIC.has(path) || PLATFORM.has(path)
}

/**
 * شاشة من لوحة الشركة أو المنصة: للي مش داخل (جلسته انتهت، أو فتح رابط محفوظ) بتتعرض شاشة الدخول في نفس
 * العنوان بدل 404، فبعد الدخول بيرجع لنفس الصفحة.
 */
export function needsSignIn(hash: string): boolean {
  const path = hashPath(hash)
  return !PUBLIC.has(path) && (COMPANY.has(path) || PLATFORM.has(path))
}

// روابط بتوصل بالبريد (تعيين كلمة سر جديدة، وتأكيد البريد). بتتفتح حتى لو الشخص مسجّل الدخول: اللي بيأكد
// بريده غالباً داخل حسابه، ولو اتحوّل للوحة الرابط كان هيضيع من غير ما يعمل حاجة (ADR-0031).
const EMAIL_LINKS = new Set(['#/reset-password', '#/verify-email', '#/invitation'])

export function isEmailLinkHash(hash: string): boolean {
  return EMAIL_LINKS.has(hashPath(hash))
}

// صفحات الزائر بس. بعد الدخول ملهاش معنى، وشريط العنوان كان بيفضل عليها (#/login) واللوحة مفتوحة.
// (#/register مش هنا: صفحة التسجيل بتحوّل بنفسها بعد ما تبدأ التجربة المختارة.)
const GUEST_ONLY = new Set(['#/login', '#/forgot-password'])

/**
 * العنوان اللي المسجّل يتحوّل له لو واقف على صفحة زائر: مستخدم المنصة للنظرة العامة، ومستخدم الشركة
 * لاشتراكاته. null لو مفيش تحويل. (دالة نقية للاختبار.)
 */
export function signedInRedirect(hash: string, kind: 'platform' | 'tenant'): string | null {
  if (!GUEST_ONLY.has(hashPath(hash))) return null
  return kind === 'platform' ? '#/overview' : '#/'
}

/** صفحات الحساب اللي التطبيق بيعرضها للزائر (والباقي صفحات تسويقية بمسارات حقيقية). */
export type AccountRoute = 'login' | 'register' | 'forgot-password' | 'reset-password' | 'verify-email' | 'invitation'

const ACCOUNT_ROUTES: Readonly<Record<string, AccountRoute>> = {
  '#/login': 'login',
  '#/register': 'register',
  '#/forgot-password': 'forgot-password',
  '#/reset-password': 'reset-password',
  '#/verify-email': 'verify-email',
  '#/invitation': 'invitation',
}

/** صفحة الحساب للـ hash ده، أو null لو مش صفحة حساب. */
export function accountRouteOf(hash: string): AccountRoute | null {
  const path = hashPath(hash)
  return Object.hasOwn(ACCOUNT_ROUTES, path) ? (ACCOUNT_ROUTES[path] ?? null) : null
}

/**
 * الزائر (من غير دخول) جوه التطبيق: العنوان اللي يتحوّل له، أو null لو يفضل مكانه. `/app` من غير hash بيفتح
 * الدخول (`#/login`، تحويل جوه الصفحة)؛ ورابط صفحة تسويقية (`#/`، `#/plans?product=x`، `#/system?code=x`)
 * بيروح لمسارها الحقيقي (تحميل صفحة). صفحات الحساب والروابط الغير معروفة (404) بتفضل.
 */
export function anonymousRedirect(hash: string): string | null {
  if (hash === '' || hash === '#') return '#/login'
  if (accountRouteOf(hash) !== null) return null
  return marketingUrlOfHash(hash)
}
