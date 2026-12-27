// الأدوار والتنقل في لوحة التحكم: مين يشوف إيه، وروابط الصفحات.
import type { PlatformRole } from '@axor/contracts'

// ---------- الصلاحيات والتنقل ----------

// نسخة للعرض من جدول الأدوار في الخادم (backend/src/domain/permissions.ts). الخادم هو المرجع وهو اللي
// بيرفض؛ الواجهة بتخفي بس اللي هيترفض. الجدول الحقيقي بيتعرض في صفحة «مستخدمو المنصة» من GET /admin/permissions.
export type Capability =
  | 'tenants:read'
  | 'tenants:manage'
  | 'subscriptions:read'
  | 'subscriptions:manage'
  | 'plans:manage'
  | 'users:read'
  | 'audit:read'
  | 'site:manage'
  | 'staff:manage'
  | 'settings:read'
  | 'export'
  | 'support:manage'
  | 'announcements:manage'

const ADMIN_CAPABILITIES: readonly Capability[] = [
  'tenants:read',
  'tenants:manage',
  'subscriptions:read',
  'subscriptions:manage',
  'plans:manage',
  'users:read',
  'audit:read',
  'site:manage',
  'settings:read',
  'export',
  'support:manage',
  'announcements:manage',
]

const ROLE_CAPABILITIES: Readonly<Record<PlatformRole, readonly Capability[]>> = {
  owner: [...ADMIN_CAPABILITIES, 'staff:manage'],
  admin: ADMIN_CAPABILITIES,
  support: ['tenants:read', 'subscriptions:read', 'users:read', 'support:manage'],
}

export function isPlatformRole(role: unknown): role is PlatformRole {
  return role === 'owner' || role === 'admin' || role === 'support'
}

/** الدور ده يقدر على كده؟ أي دور مش معروف (أو غايب): لأ. */
export function can(role: unknown, capability: Capability): boolean {
  return isPlatformRole(role) && ROLE_CAPABILITIES[role].includes(capability)
}

export type AdminRoute =
  | 'overview'
  | 'tenants'
  | 'company'
  | 'renewals'
  | 'calendar'
  | 'forecast'
  | 'subscriptions'
  | 'products'
  | 'plans'
  | 'site'
  | 'audit'
  | 'staff'
  | 'settings'
  | 'tickets'
  | 'announcements'

export interface AdminNavEntry {
  route: AdminRoute
  href: string
  label: string
  /** null = أي موظف منصة. */
  needs: Capability | null
  /** المجموعة اللي العنصر تحتها في القائمة الجانبية. */
  group: AdminNavGroup
}

/** مجموعات القائمة الجانبية، بالترتيب (المرجع 9). */
export const ADMIN_NAV_GROUPS = ['متابعة', 'الكتالوج', 'الإدارة'] as const
export type AdminNavGroup = (typeof ADMIN_NAV_GROUPS)[number]

/** ترتيب لوحة التحكم في تلات مجموعات: المتابعة اليومية، ثم الكتالوج والمحتوى، ثم الإدارة. */
export const ADMIN_NAV: readonly AdminNavEntry[] = [
  { route: 'overview', href: '#/overview', label: 'نظرة عامة', needs: null, group: 'متابعة' },
  { route: 'tickets', href: '#/tickets', label: 'الطلبات', needs: 'support:manage', group: 'متابعة' },
  { route: 'renewals', href: '#/renewals', label: 'التجديدات', needs: 'subscriptions:read', group: 'متابعة' },
  { route: 'calendar', href: '#/calendar', label: 'تقويم التجديدات', needs: 'subscriptions:read', group: 'متابعة' },
  { route: 'forecast', href: '#/forecast', label: 'توقعات 30 يوم', needs: 'subscriptions:read', group: 'متابعة' },
  { route: 'tenants', href: '#/tenants', label: 'الشركات', needs: 'tenants:read', group: 'الكتالوج' },
  { route: 'subscriptions', href: '#/subscriptions', label: 'الاشتراكات', needs: 'subscriptions:read', group: 'الكتالوج' },
  { route: 'products', href: '#/products', label: 'الأنظمة والأنشطة', needs: 'plans:manage', group: 'الكتالوج' },
  { route: 'plans', href: '#/plans', label: 'الباقات', needs: 'plans:manage', group: 'الكتالوج' },
  { route: 'announcements', href: '#/announcements', label: 'الإعلانات', needs: 'announcements:manage', group: 'الكتالوج' },
  { route: 'site', href: '#/site', label: 'محتوى الموقع', needs: 'site:manage', group: 'الكتالوج' },
  { route: 'audit', href: '#/audit', label: 'سجل التدقيق', needs: 'audit:read', group: 'الإدارة' },
  { route: 'staff', href: '#/staff', label: 'مستخدمو المنصة', needs: null, group: 'الإدارة' },
  { route: 'settings', href: '#/settings', label: 'الإعدادات', needs: 'settings:read', group: 'الإدارة' },
]

/** عناصر القائمة اللي الدور ده يشوفها، بنفس الترتيب. */
export function adminNavFor(role: unknown): AdminNavEntry[] {
  if (!isPlatformRole(role)) return []
  return ADMIN_NAV.filter((entry) => entry.needs === null || can(role, entry.needs))
}

/** الصفحة دي مسموحة للدور؟ صفحة الشركة بتتبع صلاحية قراءة الشركات. */
export function canOpen(role: unknown, route: AdminRoute): boolean {
  if (!isPlatformRole(role)) return false
  if (route === 'company') return can(role, 'tenants:read')
  const entry = ADMIN_NAV.find((item) => item.route === route)
  return entry !== undefined && (entry.needs === null || can(role, entry.needs))
}

/** رابط ملف الشركة. */
export function companyHref(id: string): string {
  return `#/company?id=${encodeURIComponent(id)}`
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** قيمة باراميتر من الـ hash (`#/x?a=b`)، أو null. */
export function hashParam(hash: string, name: string): string | null {
  const at = hash.indexOf('?')
  if (at < 0) return null
  const value = new URLSearchParams(hash.slice(at + 1)).get(name)
  return value === null || value === '' ? null : value
}

/** رقم الشركة من `#/company?id=`، أو null لو غايب أو مش UUID (فما بنبعتش للخادم طلب معروف إنه غلط). */
export function companyIdOf(hash: string): string | null {
  const id = hashParam(hash, 'id')
  return id !== null && UUID.test(id) ? id.toLowerCase() : null
}
