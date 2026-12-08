
// روابط الصفحات العامة (الـ navbar والـ footer) ومنطق «الصفحة الحالية». نقي من غير DOM عشان يتختبر.
// الصفحات التسويقية بمسارات حقيقية (`/plans`) والحساب تحت التطبيق (`/app#/login`) (ADR-0055). أي رابط بيتضاف
// هنا لازم صفحته تكون موجودة (الاختبار بيتأكد إن كل رابط معروف في `site-routes.ts` أو `routes.ts`).

import { hashPath } from './routes.ts'
import { APP_PATH, MARKETING_PATHS, appHref, matchMarketingPath, pathOf } from './site-routes.ts'

export interface PublicLink {
  href: string
  label: string
}

/**
 * «عالم AXOR» (ADR-0057): صفحته بتتسجّل في `site-routes.ts`. الرابط بيتعرض بس لو المسار معروف هناك، عشان
 * قاعدة «مفيش رابط يودّي لـ 404» تفضل صح حتى لو الصفحة اتشالت أو لسه ما اتضافتش.
 */
export const WORLD_HREF = '/world'
export const WORLD_LINK: PublicLink | null = matchMarketingPath(WORLD_HREF) === null ? null : { href: WORLD_HREF, label: 'عالم AXOR' }

export const PUBLIC_NAV: readonly PublicLink[] = [
  { href: MARKETING_PATHS.home, label: 'الرئيسية' },
  ...(WORLD_LINK === null ? [] : [WORLD_LINK]),
  { href: MARKETING_PATHS.systems, label: 'الأنظمة' },
  { href: MARKETING_PATHS.plans, label: 'الباقات' },
]

/** روابط المعلومات (الـ footer). نصوص الأربع صفحات الأولى بتتكتب من لوحة الإدارة (ADR-0028). */
export const PUBLIC_INFO_LINKS: readonly PublicLink[] = [
  { href: MARKETING_PATHS.faq, label: 'الأسئلة الشائعة' },
  { href: MARKETING_PATHS.contact, label: 'تواصل معنا' },
  { href: MARKETING_PATHS.terms, label: 'الشروط والأحكام' },
  { href: MARKETING_PATHS.privacy, label: 'سياسة الخصوصية' },
  { href: MARKETING_PATHS.trial, label: 'شروط التجربة المجانية' },
]

/** رابط صفحة الدخول من أي صفحة في الموقع. */
export const LOGIN_HREF = appHref('#/login')

export const PUBLIC_ACCOUNT_LINKS: readonly PublicLink[] = [
  { href: LOGIN_HREF, label: 'دخول' },
  { href: appHref('#/register'), label: 'تسجيل شركة' },
]

/**
 * عنوان الصفحة الحالية بالشكل اللي الروابط مكتوبة بيه: صفحة تسويقية = مسارها (`/plans`؛ وصفحة نظام
 * `/systems/stark` بتضيّء «الأنظمة»)، وصفحة جوه التطبيق = `/app` + مسار الـ hash (`/app#/login`).
 */
export function currentSiteAddress(pathname: string, hash: string): string {
  const path = pathOf(pathname)
  if (path === APP_PATH || path === `${APP_PATH}/`) return appHref(hashPath(hash))
  const match = matchMarketingPath(path)
  if (match === null) return path
  return match.route === 'system' ? MARKETING_PATHS.systems : MARKETING_PATHS[match.route]
}

/** الرابط ده هو الصفحة الحالية؟ `address` من `currentSiteAddress`. المطابقة تامة. */
export function isCurrentPublicLink(href: string, address: string): boolean {
  return href === address
}
