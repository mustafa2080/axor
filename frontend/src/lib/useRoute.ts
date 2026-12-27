import { useMemo, useSyncExternalStore } from 'react'
import { parsePlanChoice } from './plan-choice.ts'
import type { PlanChoice } from './plan-choice.ts'
import { hashPath } from './routes.ts'

export type Route =
  | 'products'
  | 'plans'
  | 'subscriptions'
  | 'tenants'
  | 'audit'
  | 'site'
  | 'overview'
  | 'company'
  | 'renewals'
  | 'calendar'
  | 'forecast'
  | 'staff'
  | 'settings'
  | 'tickets'
  | 'announcements'

// صفحات لوحة التحكم (الجولة 5) بمساراتها.
const DASHBOARD_ROUTES: Readonly<Record<string, Route>> = {
  '#/company': 'company',
  '#/renewals': 'renewals',
  '#/calendar': 'calendar',
  '#/forecast': 'forecast',
  '#/staff': 'staff',
  '#/settings': 'settings',
  '#/tickets': 'tickets',
  '#/announcements': 'announcements',
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

/** مسار بسيط على الـ hash (#/products أو #/plans أو #/subscriptions) من غير مكتبة routing. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => '',
  )
  const path = hashPath(hash)
  if (path === '#/plans') return 'plans'
  if (path === '#/subscriptions') return 'subscriptions'
  if (path === '#/tenants') return 'tenants'
  if (path === '#/audit') return 'audit'
  if (path === '#/site') return 'site'
  if (path === '#/overview') return 'overview'
  if (Object.hasOwn(DASHBOARD_ROUTES, path)) return DASHBOARD_ROUTES[path] ?? 'products'
  return 'products'
}

const currentHash = () => window.location.hash
const serverHash = () => ''

/** الـ hash الحالي (بيتحدّث مع كل تنقل). بنستخدمه عشان نعرف لو الرابط مش معروف. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, currentHash, serverHash)
}

export type CompanyRoute = 'subscriptions' | 'start' | 'members' | 'profile' | 'activity' | 'tickets'

/** الرابط اللي بنوصّل عليه الزائر لو التسجيل نجح وبدء التجربة اللي اختارها فشل. */
export const TRIAL_FAILED_HASH = '#/start?trial=failed'

/** هل الرابط ده معناه «التسجيل تم لكن بدء التجربة فشل»؟ (دالة نقية للاختبار). */
export function isTrialFailedHash(hash: string): boolean {
  return hash === TRIAL_FAILED_HASH
}

/** مسارات لوحة الشركة: #/ (اشتراكاتي) و#/start (ابدأ تجربة، ممكن معاه ?trial=failed) و#/members (الأعضاء) و#/profile (ملف الشركة) و#/activity (سجل الشركة) و#/tickets (الطلبات). */
export function useCompanyRoute(): CompanyRoute {
  const hash = useSyncExternalStore(subscribe, currentHash, serverHash)
  const path = hash.split('?')[0]
  if (path === '#/start') return 'start'
  if (path === '#/members') return 'members'
  if (path === '#/profile') return 'profile'
  if (path === '#/activity') return 'activity'
  if (path === '#/tickets') return 'tickets'
  return 'subscriptions'
}

/** true لما الزائر وصل لـ #/start بعد فشل بدء التجربة عقب التسجيل. */
export function useTrialFailed(): boolean {
  const hash = useSyncExternalStore(subscribe, currentHash, serverHash)
  return isTrialFailedHash(hash)
}

/** الباقة اللي الزائر اختارها قبل التسجيل (من الرابط)، أو null. */
export function usePlanChoice(): PlanChoice | null {
  const hash = useSyncExternalStore(subscribe, currentHash, serverHash)
  return useMemo(() => parsePlanChoice(hash), [hash])
}
