import { LOGIN_HREF, WORLD_HREF } from './public-nav.ts'
import { MARKETING_PATHS } from './site-routes.ts'

// أي أيقونة ليها كل رابط في شريط التنقل العام (`NavIcon`). نقي من غير DOM عشان يتختبر.

export type NavIconKind = 'home' | 'world' | 'systems' | 'plans' | 'login' | 'cta'

const KIND_BY_HREF: ReadonlyMap<string, NavIconKind> = new Map([
  [MARKETING_PATHS.home, 'home'],
  [WORLD_HREF, 'world'],
  [MARKETING_PATHS.systems, 'systems'],
  [MARKETING_PATHS.plans, 'plans'],
  [LOGIN_HREF, 'login'],
])

/** نوع أيقونة رابط في الشريط؛ `null` لرابط ملوش أيقونة (فالرابط بيفضل نص من غير فراغ). */
export function navIconKind(href: string): NavIconKind | null {
  return KIND_BY_HREF.get(href) ?? null
}
