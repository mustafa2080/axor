// أسماء عربية لأكواد الباقات والحدود والميزات (نقي). الكتالوج بيخزّن أكواد إنجليزية حرة (`users`،
// `api_access`، `pro`)، والعميل ما ينفعش يشوف كود. المعروف ليه اسم عربي ثابت هنا؛ غير المعروف بيتعرض
// مقروءاً (الشرطة السفلية مسافة وأول حرف كبير) بدل ما يختفي أو يتعرض كـ code. الكود نفسه بيفضل هو المفتاح
// في الروابط والطلبات: التسمية للعرض بس.

import { NOUNS, countPhrase } from './plural.ts'
import type { Noun } from './plural.ts'

const PLAN_NAMES: Readonly<Record<string, string>> = {
  free: 'المجانية',
  trial: 'التجريبية',
  starter: 'البداية',
  basic: 'الأساسية',
  standard: 'القياسية',
  plus: 'بلس',
  growth: 'النمو',
  pro: 'الاحترافية',
  professional: 'الاحترافية',
  business: 'الأعمال',
  premium: 'المميزة',
  enterprise: 'المؤسسات',
  unlimited: 'غير المحدودة',
}

/** المعدود في جملة الحد («25 مستخدم»، «5 مستخدمين») وأي كلام بعده («في الشهر»). */
const LIMIT_NOUNS: Readonly<Record<string, { noun: Noun; tail?: string }>> = {
  users: { noun: NOUNS.user },
  seats: { noun: NOUNS.seat },
  members: { noun: NOUNS.member },
  branches: { noun: NOUNS.branch },
  warehouses: { noun: NOUNS.warehouse },
  drivers: { noun: NOUNS.driver },
  vehicles: { noun: NOUNS.vehicle },
  customers: { noun: NOUNS.customer },
  products: { noun: NOUNS.product },
  orders_per_month: { noun: NOUNS.order, tail: 'في الشهر' },
  shipments_per_month: { noun: NOUNS.shipment, tail: 'في الشهر' },
  invoices_per_month: { noun: NOUNS.invoice, tail: 'في الشهر' },
  api_calls_per_month: { noun: NOUNS.order, tail: 'API في الشهر' },
}

/** عنوان الحد كصف في جدول (من غير رقم). */
const LIMIT_TITLES: Readonly<Record<string, string>> = {
  users: 'المستخدمين',
  seats: 'المقاعد',
  members: 'الأعضاء',
  branches: 'الفروع',
  warehouses: 'المخازن',
  drivers: 'المناديب',
  vehicles: 'المركبات',
  customers: 'العملاء',
  products: 'المنتجات',
  orders_per_month: 'الطلبات في الشهر',
  shipments_per_month: 'الشحنات في الشهر',
  invoices_per_month: 'الفواتير في الشهر',
  api_calls_per_month: 'طلبات API في الشهر',
  storage_gb: 'التخزين (جيجابايت)',
}

const FEATURE_LABELS: Readonly<Record<string, string>> = {
  api_access: 'ربط عن طريق API',
  reports: 'التقارير',
  advanced_reports: 'تقارير متقدمة',
  export: 'تصدير البيانات',
  excel_export: 'تصدير Excel',
  priority_support: 'دعم بأولوية',
  support: 'الدعم الفني',
  multi_branch: 'أكتر من فرع',
  custom_roles: 'أدوار مخصصة',
  audit_log: 'سجل النشاط',
  tracking: 'تتبع الشحنات',
  notifications: 'الإشعارات',
  sms_notifications: 'إشعارات SMS',
  webhooks: 'Webhooks',
  barcode: 'الباركود',
  mobile_app: 'تطبيق الموبايل',
  // أقسام نظام الشحن اللي الباقة بتفتحها (ADR-0059 §3). الشحنات والمستخدمين والإعدادات أساسية في كل باقة.
  module_dashboard: 'قسم لوحة التحكم',
  module_reps: 'قسم المناديب',
  module_zones: 'قسم المناطق والأسعار',
  module_inventory: 'قسم المخزن',
  module_business_clients: 'قسم العملاء التجاريين',
  module_finance: 'قسم الحسابات المالية',
  module_team: 'قسم الفريق',
  module_tools: 'قسم الأدوات',
  module_smart_analytics: 'التحليل الذكي',
}

/** أكواد الميزات المعروفة، عشان لوحة التحكم تقترحها بدل ما الموظف يكتبها من دماغه. */
export const KNOWN_FEATURE_CODES: readonly string[] = Object.keys(FEATURE_LABELS)

/** الكلمتين الوحيدتين لحالة ميزة في باقة، في الموقع العام ولوحة الشركة ولوحة التحكم. */
export const FEATURE_STATE = { on: 'متاحة', off: 'غير متاحة' } as const

/** كود مقروء: `route_planning` ← `Route planning`. بيتعرض باتجاه LTR لأنه لاتيني. */
export function humanizeCode(code: string): string {
  const words = code.replace(/[_-]+/g, ' ').trim()
  if (words === '') return code
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const known = (table: Readonly<Record<string, string>>, key: string): string | null =>
  Object.hasOwn(table, key) ? (table[key] ?? null) : null

export interface CodeLabel {
  text: string
  /** `true` = اسم عربي معروف. `false` = الكود نفسه بشكل مقروء (لاتيني، محتاج `dir="ltr"`). */
  translated: boolean
}

const label = (table: Readonly<Record<string, string>>, key: string): CodeLabel => {
  const text = known(table, key.toLowerCase())
  return text === null ? { text: humanizeCode(key), translated: false } : { text, translated: true }
}

/** اسم باقة كودها مالوش اسم عربي معروف. الكود نفسه بيظهر للموظفين بس، ورا كلمة «الكود». */
export const CUSTOM_PLAN_NAME = 'باقة خاصة'

/** اسم الباقة المعروض: «الأساسية» لـ `basic`، و«باقة خاصة» للكود اللي مالوش اسم (عمره ما يعرض كود خام). */
export const planName = (code: string): CodeLabel => {
  const text = known(PLAN_NAMES, String(code ?? '').toLowerCase())
  return text === null ? { text: CUSTOM_PLAN_NAME, translated: false } : { text, translated: true }
}
/** عنوان الحد (صف جدول المقارنة): «المستخدمين». */
export const limitTitle = (key: string): CodeLabel => label(LIMIT_TITLES, key)
/** اسم الميزة: «ربط عن طريق API». */
export const featureLabel = (key: string): CodeLabel => label(FEATURE_LABELS, key)

const NUMBER = new Intl.NumberFormat('ar-EG-u-nu-latn')

/** رقم حد للعرض. أي قيمة مش رقم سليم (NaN أو غير منتهي) بترجع null عشان الشاشة ما تعرضش «NaN». */
export function formatCount(value: number): string | null {
  return Number.isFinite(value) ? NUMBER.format(value) : null
}

/**
 * جملة الحد في بطاقة الباقة: «25 مستخدم»، «مستخدمين من غير حد»، أو «Route stops: 40» للمفتاح غير المعروف.
 * `null` و`undefined` = غير محدود (نفس معنى الخادم). رقم غير سليم بيتعرض «غير محدد» مش «NaN».
 */
export function limitPhrase(key: string, value: number | null | undefined): CodeLabel {
  const unit = Object.hasOwn(LIMIT_NOUNS, key.toLowerCase()) ? (LIMIT_NOUNS[key.toLowerCase()] ?? null) : null
  const title = limitTitle(key)
  if (value === null || value === undefined) {
    return { text: `${title.text}: من غير حد أقصى`, translated: title.translated }
  }
  const count = formatCount(value)
  if (count === null) return { text: `${title.text}: غير محدد`, translated: title.translated }
  if (unit === null) return { text: `${title.text}: ${count}`, translated: title.translated }
  return { text: countPhrase(value, unit.noun, unit.tail), translated: true }
}
