// لوحة تحكم المنصة: الدوال النقية (فلاتر، تسميات، شبكة التقويم، التنقل حسب الدور). من غير React ومن غير
// شبكة عشان تتختبر لوحدها. الأيام الباقية والنطاقات وصحة الشركة أرقام وأكواد جاية من الخادم؛ هنا بنسمّيها
// بالعربي ونرتبها للعرض بس، ومفيش حساب «كام يوم باقي» من تواريخ.
import type {
  ForecastGroup,
  HealthLevel,
  HealthReasonCode,
  PlatformRole,
  PlatformSettings,
  Renewal,
  RenewalBand,
  RenewalState,
  SubscriptionStatus,
  TenantStatus,
} from '@axor/contracts'
import { ApiError } from '../api/client.ts'
import { daysPhrase } from './day-ruler.ts'
import { errorMessage } from './labels.ts'
import { formatMoney } from './money.ts'
import { NOUNS, countList, countPhrase } from './plural.ts'
import type { Noun } from './plural.ts'
import type { StatusKind } from './ui-text.ts'

export const MISSING = 'غير محدد'

/** نص اختياري للعرض: القيمة نفسها، أو «غير محدد». عمره ما يرجّع null أو undefined أو نص فاضي. */
export function orMissing(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : MISSING
}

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
]

const ROLE_CAPABILITIES: Readonly<Record<PlatformRole, readonly Capability[]>> = {
  owner: [...ADMIN_CAPABILITIES, 'staff:manage'],
  admin: ADMIN_CAPABILITIES,
  support: ['tenants:read', 'subscriptions:read', 'users:read'],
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
  { route: 'renewals', href: '#/renewals', label: 'التجديدات', needs: 'subscriptions:read', group: 'متابعة' },
  { route: 'calendar', href: '#/calendar', label: 'تقويم التجديدات', needs: 'subscriptions:read', group: 'متابعة' },
  { route: 'forecast', href: '#/forecast', label: 'توقعات 30 يوم', needs: 'subscriptions:read', group: 'متابعة' },
  { route: 'tenants', href: '#/tenants', label: 'الشركات', needs: 'tenants:read', group: 'الكتالوج' },
  { route: 'subscriptions', href: '#/subscriptions', label: 'الاشتراكات', needs: 'subscriptions:read', group: 'الكتالوج' },
  { route: 'products', href: '#/products', label: 'الأنظمة والأنشطة', needs: 'plans:manage', group: 'الكتالوج' },
  { route: 'plans', href: '#/plans', label: 'الباقات', needs: 'plans:manage', group: 'الكتالوج' },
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

// ---------- التجديدات: الفلاتر ----------

export type RenewalWindow = 7 | 14 | 30 | 'all'

export interface RenewalFilters {
  within: RenewalWindow
  includeOverdue: boolean
  productCode: string | null
  status: SubscriptionStatus | null
}

export const RENEWAL_WINDOWS: readonly RenewalWindow[] = [7, 14, 30, 'all']
export const DEFAULT_RENEWAL_FILTERS: RenewalFilters = { within: 30, includeOverdue: true, productCode: null, status: null }

/** الحالات اللي ليها معنى في قائمة التجديدات (الملغي مش بيتجدد من هنا). */
export const RENEWAL_STATUS_FILTERS: readonly SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'expired']

const PRODUCT_CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/

export function windowLabel(window: RenewalWindow): string {
  return window === 'all' ? 'الكل' : countPhrase(window, NOUNS.day)
}

/** باراميترات GET /admin/renewals (ونفسها لتصدير CSV). القيم الافتراضية بتتبعت صريحة عشان الرابط يوصف نفسه. */
export function renewalsQuery(filters: RenewalFilters): URLSearchParams {
  const query = new URLSearchParams({ within: String(filters.within), includeOverdue: filters.includeOverdue ? 'true' : 'false' })
  if (filters.productCode !== null) query.set('productCode', filters.productCode)
  if (filters.status !== null) query.set('status', filters.status)
  return query
}

/** الفلاتر من رابط الصفحة (`#/renewals?within=7&overdue=0`). أي قيمة مش معروفة بترجع للافتراضي. */
export function parseRenewalFilters(hash: string): RenewalFilters {
  const within = hashParam(hash, 'within')
  const overdue = hashParam(hash, 'overdue')
  const product = hashParam(hash, 'product')
  const status = hashParam(hash, 'status')
  return {
    within: within === '7' ? 7 : within === '14' ? 14 : within === 'all' ? 'all' : 30,
    includeOverdue: overdue !== '0',
    productCode: product !== null && PRODUCT_CODE.test(product) ? product : null,
    status: RENEWAL_STATUS_FILTERS.find((item) => item === status) ?? null,
  }
}

/** رابط صفحة التجديدات بالفلاتر دي. الافتراضي ما بيتكتبش. */
export function renewalsHref(filters: Partial<RenewalFilters> = {}): string {
  const merged = { ...DEFAULT_RENEWAL_FILTERS, ...filters }
  const query = new URLSearchParams()
  if (merged.within !== 30) query.set('within', String(merged.within))
  if (!merged.includeOverdue) query.set('overdue', '0')
  if (merged.productCode !== null) query.set('product', merged.productCode)
  if (merged.status !== null) query.set('status', merged.status)
  const text = query.toString()
  return text === '' ? '#/renewals' : `#/renewals?${text}`
}

// ---------- التجديدات: الكلام ----------

const BAND: Readonly<Record<RenewalBand, { kind: StatusKind; word: string }>> = {
  overdue: { kind: 'danger', word: 'متأخر' },
  within_7: { kind: 'attention', word: 'خلال 7 أيام' },
  within_14: { kind: 'active', word: 'خلال 14 يوم' },
  within_30: { kind: 'active', word: 'خلال 30 يوم' },
  later: { kind: 'active', word: 'بعد أكتر من 30 يوم' },
  none: { kind: 'ended', word: 'من غير تاريخ' },
}

/** كلمة الاستعجال وشكل علامتها لنطاق الخادم. نطاق مش معروف (خادم أحدث): «غير محدد» من غير ما الصفحة تقع. */
export function bandStatus(band: unknown): { kind: StatusKind; word: string } {
  return typeof band === 'string' && Object.hasOwn(BAND, band) ? BAND[band as RenewalBand] : { kind: 'ended', word: MISSING }
}

/** جملة الباقي من رقم الخادم: «باقي 9 أيام»، «ينتهي اليوم»، «متأخر 3 أيام»، «من غير تاريخ انتهاء». */
export function remainingWords(renewal: Pick<Renewal, 'daysRemaining' | 'state'> | null | undefined): string {
  if (renewal === null || renewal === undefined) return MISSING
  if (renewal.state === 'canceled') return 'ملغي'
  const days = renewal.daysRemaining
  if (typeof days !== 'number' || !Number.isFinite(days)) return 'من غير تاريخ انتهاء'
  if (days < 0) return `${renewal.state === 'expired' ? 'انتهى من' : 'متأخر'} ${daysPhrase(-days)}`
  if (days === 0) return 'ينتهي اليوم'
  return `باقي ${daysPhrase(days)}`
}

const RENEWAL_STATE: Readonly<Record<RenewalState, string>> = {
  trial: 'تجربة',
  active: 'مدفوع',
  past_due: 'متأخر السداد',
  canceled: 'ملغي',
  expired: 'منتهي',
  no_end_date: 'من غير تاريخ انتهاء',
}

export function renewalStateLabel(state: unknown): string {
  return typeof state === 'string' && Object.hasOwn(RENEWAL_STATE, state) ? RENEWAL_STATE[state as RenewalState] : MISSING
}

const SUBSCRIPTION_KIND: Readonly<Record<SubscriptionStatus, StatusKind>> = {
  trialing: 'pending',
  active: 'active',
  past_due: 'danger',
  canceled: 'ended',
  expired: 'ended',
}

export function subscriptionKind(status: unknown): StatusKind {
  return typeof status === 'string' && Object.hasOwn(SUBSCRIPTION_KIND, status) ? SUBSCRIPTION_KIND[status as SubscriptionStatus] : 'ended'
}

const TENANT_KIND: Readonly<Record<TenantStatus, StatusKind>> = { active: 'active', suspended: 'danger', closed: 'ended' }

export function tenantKind(status: unknown): StatusKind {
  return typeof status === 'string' && Object.hasOwn(TENANT_KIND, status) ? TENANT_KIND[status as TenantStatus] : 'ended'
}

/**
 * أقرب تجديد من اشتراكات الشركة: أصغر `daysRemaining` بين الاشتراكات اللي لسه ليها تاريخ ومش ملغية.
 * مقارنة أرقام الخادم بس. null لو مفيش.
 */
export function nearestRenewal<S extends { renewal: Renewal }>(subscriptions: readonly S[] | null | undefined): S | null {
  let best: S | null = null
  for (const subscription of subscriptions ?? []) {
    const days = subscription.renewal?.daysRemaining
    if (typeof days !== 'number' || !Number.isFinite(days) || subscription.renewal.state === 'canceled') continue
    if (best === null || days < (best.renewal.daysRemaining ?? Infinity)) best = subscription
  }
  return best
}

// ---------- صحة الشركة ----------

const HEALTH: Readonly<Record<HealthLevel, { kind: StatusKind; word: string }>> = {
  good: { kind: 'active', word: 'سليمة' },
  attention: { kind: 'attention', word: 'محتاجة متابعة' },
  at_risk: { kind: 'danger', word: 'في خطر' },
  critical: { kind: 'danger', word: 'حرجة' },
}

export function healthStatus(level: unknown): { kind: StatusKind; word: string } {
  return typeof level === 'string' && Object.hasOwn(HEALTH, level) ? HEALTH[level as HealthLevel] : { kind: 'ended', word: MISSING }
}

const HEALTH_REASONS: Readonly<Record<HealthReasonCode, string>> = {
  company_suspended: 'الشركة معلّقة ومستخدموها مش قادرين يدخلوا.',
  company_closed: 'الشركة مغلقة.',
  no_subscription: 'الشركة ما عندهاش أي اشتراك.',
  no_entitled_subscription: 'مفيش اشتراك شغّال: كل اشتراكاتها منتهية أو ملغية.',
  renewal_overdue: 'في اشتراك عدّى تاريخ تجديده.',
  renewal_within_7: 'في اشتراك ينتهي خلال 7 أيام.',
  renewal_within_14: 'في اشتراك ينتهي خلال 14 يوم.',
  no_recent_sign_in: 'محدش من أعضائها دخل من 14 يوم أو أكتر.',
  seats_full: 'كل المقاعد مستخدمة.',
  seats_nearly_full: 'المقاعد قرّبت تخلص (90% أو أكتر).',
}

/** أسباب الحالة بكلام عادي، بترتيب الخادم (الأشد أولاً). كود مش معروف بيتكتب مقروء بدل ما يختفي. */
export function healthReasons(reasons: ReadonlyArray<{ code: string }> | null | undefined): string[] {
  return (reasons ?? []).map((reason) =>
    Object.hasOwn(HEALTH_REASONS, reason.code) ? HEALTH_REASONS[reason.code as HealthReasonCode] : `سبب غير معروف (${reason.code.replace(/_/g, ' ')})`,
  )
}

// ---------- التوزيعات (نظرة عامة) ----------

export interface DistributionRow {
  key: string
  label: string
  value: number
  /** نسبة من 0 لـ 100 لطول الخط. أي قيمة موجبة بتاخد 1 على الأقل عشان تبان. */
  share: number
  kind: StatusKind
}

/** صفوف توزيع من عدّادات الخادم. القيم الغايبة أو غير السليمة = 0، والمجموع صفر = كل النسب صفر (من غير NaN). */
export function distribution<S extends string>(
  counts: Partial<Record<S | 'total', number>> | null | undefined,
  order: readonly S[],
  labels: Readonly<Record<S, string>>,
  kinds: Readonly<Record<S, StatusKind>>,
): DistributionRow[] {
  const valueOf = (key: S): number => {
    const value = counts?.[key]
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  }
  const max = Math.max(0, ...order.map(valueOf))
  return order.map((key) => {
    const value = valueOf(key)
    return { key, label: labels[key], value, share: max === 0 || value === 0 ? 0 : Math.max(1, Math.round((value / max) * 100)), kind: kinds[key] }
  })
}

/** كام اشتراك في كل يوم من أيام الشريط (0 = النهارده). الأيام برا المدى أو الغايبة ما بتتعدّش. */
export function stripCounts(items: ReadonlyArray<{ renewal: Pick<Renewal, 'daysRemaining'> }>, days = 30): number[] {
  const counts = Array.from({ length: days + 1 }, () => 0)
  for (const item of items) {
    const day = item.renewal?.daysRemaining
    if (typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= days) counts[day] = (counts[day] ?? 0) + 1
  }
  return counts
}

// ---------- التقويم ----------

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH = /^(\d{4})-(\d{2})$/

/**
 * أيام الأسبوع بترتيب العرض. الأسبوع في مصر بيبدأ السبت (الجمعة والسبت إجازة، والعمل من الأحد)، فأول
 * عمود في التقويم هو السبت.
 */
export const WEEKDAYS = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'] as const

/** رقم العمود (0 = السبت ... 6 = الجمعة) لتاريخ `YYYY-MM-DD`، أو null لو مش تاريخ. من غير منطقة زمنية. */
export function weekdayColumn(date: string): number | null {
  const match = DATE.exec(date)
  if (match === null) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const utc = new Date(Date.UTC(year, month - 1, day))
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return null
  // getUTCDay: 0 = الأحد ... 6 = السبت. السبت أول عمود.
  return (utc.getUTCDay() + 1) % 7
}

export interface CalendarCell {
  date: string
  /** رقم اليوم في الشهر (1..31) للعرض. */
  day: number
  count: number
  trials: number
  today: boolean
}

/**
 * شبكة الشهر من أيام الخادم: صفوف من 7 خانات، السبت أول عمود، والخانات اللي برا الشهر null. حدود الشهر هي
 * الأيام اللي الخادم رجّعها بالظبط (مش بنحسب عدد أيام الشهر هنا). أيام بتاريخ غير سليم بتتشال.
 */
export function calendarGrid(
  days: ReadonlyArray<{ date: string; count?: number | null; trials?: number | null }> | null | undefined,
  today: string | null = null,
): Array<Array<CalendarCell | null>> {
  const cells: Array<CalendarCell | null> = []
  for (const entry of days ?? []) {
    const column = weekdayColumn(entry.date)
    if (column === null) continue
    if (cells.length === 0) for (let pad = 0; pad < column; pad += 1) cells.push(null)
    const count = typeof entry.count === 'number' && Number.isFinite(entry.count) && entry.count > 0 ? Math.floor(entry.count) : 0
    const trials = typeof entry.trials === 'number' && Number.isFinite(entry.trials) && entry.trials > 0 ? Math.floor(entry.trials) : 0
    cells.push({ date: entry.date, day: Number(entry.date.slice(8, 10)), count, trials, today: today !== null && entry.date === today })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: Array<Array<CalendarCell | null>> = []
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7))
  return weeks
}

/** الشهر اللي قبل أو بعد `YYYY-MM` (للرابط بس؛ الخادم هو اللي بيرجّع أيام الشهر). null لو النص مش شهر. */
export function shiftMonth(month: string, by: 1 | -1): string | null {
  const match = MONTH.exec(month)
  if (match === null) return null
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + by
  const year = Math.floor(index / 12)
  if (Number(match[2]) < 1 || Number(match[2]) > 12 || year < 1970 || year > 9999) return null
  return `${year}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** `?month=` من الرابط لو شكله `YYYY-MM`، وإلا null (الخادم يختار الشهر الحالي). */
export function monthOf(hash: string): string | null {
  const month = hashParam(hash, 'month')
  if (month === null) return null
  const match = MONTH.exec(month)
  return match !== null && Number(match[2]) >= 1 && Number(match[2]) <= 12 ? month : null
}

const MONTH_TITLE = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const DAY_TITLE = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const SHORT_DAY = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/** «ديسمبر 2026» من `2026-12`، أو «غير محدد». */
export function monthTitle(month: unknown): string {
  const match = typeof month === 'string' ? MONTH.exec(month) : null
  if (match === null || Number(match[2]) < 1 || Number(match[2]) > 12) return MISSING
  return MONTH_TITLE.format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)))
}

function utcDate(date: unknown): Date | null {
  if (typeof date !== 'string' || weekdayColumn(date) === null) return null
  return new Date(`${date}T00:00:00Z`)
}

/** «الخميس، 10 ديسمبر 2026» من تاريخ تقويمي `YYYY-MM-DD` (يوم المنصة، من غير تحويل منطقة)، أو «غير محدد». */
export function calendarDayTitle(date: unknown): string {
  const value = utcDate(date)
  return value === null ? MISSING : DAY_TITLE.format(value)
}

/** «10 ديسمبر» من `YYYY-MM-DD`، أو «غير محدد». */
export function calendarDayShort(date: unknown): string {
  const value = utcDate(date)
  return value === null ? MISSING : SHORT_DAY.format(value)
}

// ---------- التوقعات ----------

/** مبالغ مجموعة التوقع زي ما الخادم رجّعها: مبلغ لكل عملة، من غير تحويل ومن غير جمع عملات على بعض. */
export function forecastAmounts(group: ForecastGroup | null | undefined): string[] {
  return (group?.amounts ?? [])
    .filter((amount) => typeof amount.amountMinor === 'number' && Number.isFinite(amount.amountMinor) && typeof amount.currency === 'string' && amount.currency !== '')
    .map((amount) => formatMoney(amount.amountMinor, amount.currency))
}

export function groupCount(group: ForecastGroup | null | undefined): number {
  const count = group?.count
  return typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
}

/** «3 منها من غير سعر» لو في اشتراكات باقتها ملهاش سعر ساري، وإلا null. */
export function unpricedNote(group: ForecastGroup | null | undefined): string | null {
  const unpriced = group?.unpriced
  if (typeof unpriced !== 'number' || !Number.isFinite(unpriced) || unpriced <= 0) return null
  return `منها ${countPhrase(Math.floor(unpriced), NOUNS.subscription)} من غير سعر ساري`
}

// ---------- مستخدمو المنصة ----------

const PERMISSION_LABELS: Readonly<Record<string, string>> = {
  'platform:tenants:read': 'عرض الشركات وملفاتها',
  'platform:tenants:manage': 'تعديل بيانات الشركات وتعليقها',
  'platform:plans:manage': 'إدارة الأنظمة والباقات والأسعار',
  'platform:subscriptions:read': 'عرض الاشتراكات والتجديدات',
  'platform:subscriptions:manage': 'تجديد وتفعيل وإلغاء الاشتراكات',
  'platform:users:read': 'عرض أعضاء الشركات',
  'platform:audit:read': 'قراءة سجل التدقيق',
  'platform:site:manage': 'تعديل محتوى الموقع',
  'platform:tenant-data:access': 'الدخول على بيانات شركة (إجراء مسجّل)',
  'platform:users:manage': 'إدارة مستخدمي المنصة',
  'platform:settings:read': 'عرض إعدادات المنصة',
  'platform:export': 'تصدير CSV',
}

export function permissionLabel(permission: string): { text: string; translated: boolean } {
  return Object.hasOwn(PERMISSION_LABELS, permission) ? { text: PERMISSION_LABELS[permission] ?? permission, translated: true } : { text: permission, translated: false }
}

export const PLATFORM_ROLES: readonly PlatformRole[] = ['owner', 'admin', 'support']

/** صفوف جدول الصلاحيات: كل صلاحية ظهرت عند أي دور، ومين عنده إيه. الترتيب بترتيب المالك ثم الباقي. */
export function permissionRows(platform: Partial<Record<string, readonly string[]>> | null | undefined): Array<{ permission: string; roles: Record<PlatformRole, boolean> }> {
  const seen: string[] = []
  for (const role of PLATFORM_ROLES) for (const permission of platform?.[role] ?? []) if (!seen.includes(permission)) seen.push(permission)
  return seen.map((permission) => ({
    permission,
    roles: {
      owner: (platform?.owner ?? []).includes(permission),
      admin: (platform?.admin ?? []).includes(permission),
      support: (platform?.support ?? []).includes(permission),
    },
  }))
}

const PASSWORD_ISSUES: Readonly<Record<string, string>> = {
  'Password is too short': 'كلمة السر قصيرة (12 حرف على الأقل).',
  'Password is too long': 'كلمة السر طويلة (128 حرف كحد أقصى).',
  'Password is too common': 'كلمة السر شائعة جداً. اختار كلمة أصعب.',
  'Password must not contain the email address': 'كلمة السر ما ينفعش تحتوي على البريد الإلكتروني.',
  'Password must not contain your email address': 'كلمة السر ما ينفعش تحتوي على البريد الإلكتروني.',
}

export type StaffError = { field: 'currentPassword' | 'password' | 'email' | null; message: string }

/** رسالة عربي واضحة لأخطاء إدارة مستخدمي المنصة، ومعاها الحقل اللي الخطأ يخصه لو معروف. */
export function staffError(error: unknown): StaffError {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_CURRENT_PASSWORD') return { field: 'currentPassword', message: 'كلمة السر غير صحيحة' }
    if (error.code === 'CONFLICT') {
      if (error.message.includes('own role or status')) return { field: null, message: 'ما ينفعش تغيّر دورك أو حالتك بنفسك. اطلب من مالك تاني.' }
      if (error.message.includes('at least one active owner')) return { field: null, message: 'ما ينفعش: لازم يفضل في المنصة مالك نشط واحد على الأقل.' }
      if (error.message.includes('Two-step verification is not on')) return { field: null, message: 'التحقق بخطوتين مش مفعّل للحساب ده (ممكن حد لغاه). حدّث القائمة.' }
      if (error.message.includes('already exists')) return { field: 'email', message: 'البريد ده مسجّل بالفعل لمستخدم تاني.' }
      return { field: null, message: 'العملية دي مش متاحة لحالة الحساب الحالية (ممكن حد غيّرها). حدّث القائمة وجرّب تاني.' }
    }
    if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details)) {
      for (const issue of error.details as Array<{ path?: unknown; message?: unknown }>) {
        if (issue.path === 'password' && typeof issue.message === 'string') {
          return { field: 'password', message: PASSWORD_ISSUES[issue.message] ?? 'كلمة السر مش مطابقة لسياسة كلمات السر.' }
        }
        if (issue.path === 'email') return { field: 'email', message: 'اكتب بريد إلكتروني صحيح.' }
      }
    }
    if (error.code === 'FORBIDDEN') return { field: null, message: 'إدارة مستخدمي المنصة للمالك بس.' }
  }
  return { field: null, message: errorMessage(error) }
}

// ---------- الاشتراك: أخطاء التجديد وتغيير الباقة ----------

export function renewError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'CONFLICT') {
      if (error.message.includes('changed meanwhile')) return 'الاشتراك اتغيّر من حد تاني وأنت فاتح الشاشة. حدّثنا البيانات؛ راجع التاريخ الجديد وجرّب تاني.'
      if (error.message.includes('already on this plan')) return 'الاشتراك على الباقة دي بالفعل.'
      if (error.message.includes('Only a running subscription')) return 'تغيير الباقة للاشتراك الشغّال بس (تجربة أو نشط).'
      return 'العملية دي مش متاحة لحالة الاشتراك الحالية. حدّث الصفحة وجرّب تاني.'
    }
    if (error.code === 'BAD_REQUEST') {
      if (error.message.includes('in the future')) return 'تاريخ النهاية لازم يكون في المستقبل.'
      if (error.message.includes('years away')) return 'تاريخ النهاية أبعد من 5 سنين.'
    }
    if (error.code === 'NOT_FOUND') return 'الباقة أو الاشتراك مش موجود (ممكن الباقة اتأرشفت). حدّث الصفحة وجرّب تاني.'
  }
  return errorMessage(error, 'subscription', { retrySafe: true })
}

/** عدد أيام التجديد من نص الحقل: رقم صحيح من 1 لـ 1830 (حد الخادم)، أو null. */
export function parseRenewDays(text: string): number | null {
  if (!/^\d{1,4}$/.test(text.trim())) return null
  const days = Number(text.trim())
  return days >= 1 && days <= 1830 ? days : null
}

// ---------- المنطقة الزمنية ----------

const ZONE_CITIES: Readonly<Record<string, string>> = {
  'Africa/Cairo': 'القاهرة',
  'Asia/Riyadh': 'الرياض',
  'Asia/Dubai': 'دبي',
  'Asia/Kuwait': 'الكويت',
  'Asia/Qatar': 'الدوحة',
  'Asia/Bahrain': 'المنامة',
  'Asia/Amman': 'عمّان',
  'Asia/Beirut': 'بيروت',
  'Asia/Baghdad': 'بغداد',
  'Africa/Tripoli': 'طرابلس',
  'Africa/Tunis': 'تونس',
  'Africa/Algiers': 'الجزائر',
  'Africa/Casablanca': 'الدار البيضاء',
  'Africa/Khartoum': 'الخرطوم',
  'Europe/Istanbul': 'إسطنبول',
  'Europe/London': 'لندن',
  UTC: 'التوقيت العالمي UTC',
}

/** اسم المنطقة الزمنية للقراءة: «القاهرة» لـ `Africa/Cairo`؛ منطقة مش في القائمة بترجع بمعرّفها، والغايب null. */
export function zoneName(timeZone: unknown): string | null {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') return null
  return Object.hasOwn(ZONE_CITIES, timeZone) ? (ZONE_CITIES[timeZone] ?? timeZone) : timeZone
}

/** «بتوقيت القاهرة»؛ الغايب «بتوقيت المنصة». */
export function zonePhrase(timeZone: unknown): string {
  return `بتوقيت ${zoneName(timeZone) ?? 'المنصة'}`
}

// ---------- الإعدادات ----------

export interface SettingRow {
  key: string
  label: string
  value: string
  /** القيمة لاتينية (كود أو منطقة زمنية) فتتعرض LTR. */
  latin: boolean
  /** القيمة الخام من الخادم لما `value` اسم عربي ليها: بتتعرض ثانوية جنبه. */
  raw?: string
  note: string
}

const ENVIRONMENTS: Readonly<Record<string, string>> = { production: 'تشغيل فعلي', development: 'تطوير', test: 'اختبار' }
const MAIL_TRANSPORTS: Readonly<Record<string, string>> = { console: 'سجل الخادم، من غير إرسال فعلي', log: 'سجل الخادم، من غير إرسال فعلي', smtp: 'خادم بريد SMTP' }

/** قيمة كود من الخادم: الاسم العربي لو معروف والكود ثانوي، وإلا الكود نفسه. */
function coded(table: Readonly<Record<string, string>>, value: unknown): Pick<SettingRow, 'value' | 'latin' | 'raw'> {
  if (typeof value !== 'string' || value.trim() === '') return { value: MISSING, latin: false }
  return Object.hasOwn(table, value) ? { value: table[value] ?? value, latin: false, raw: value } : { value, latin: true }
}

const yesNo = (value: unknown): string => (value === true ? 'مفعّل' : value === false ? 'متوقف' : MISSING)
const numberOr = (value: unknown, noun: Noun): string => (typeof value === 'number' && Number.isFinite(value) ? countPhrase(value, noun) : MISSING)

/** صفوف صفحة الإعدادات من رد الخادم. أي حقل غايب (خادم أقدم) بيتعرض «غير محدد» بدل ما الصفحة تقع. */
export function settingRows(settings: Partial<PlatformSettings> | null | undefined): SettingRow[] {
  const lead = settings?.renewalReminders?.leadDays
  const minutes = settings?.sessions?.accessTokenTtlSeconds
  return [
    { key: 'environment', label: 'البيئة', ...coded(ENVIRONMENTS, settings?.environment), note: 'وضع تشغيل الخادم.' },
    { key: 'timeZone', label: 'المنطقة الزمنية', ...coded(ZONE_CITIES, settings?.timeZone), note: 'كل «اليوم» و«باقي كام يوم» في اللوحة محسوب على المنطقة دي.' },
    { key: 'instances', label: 'عدد نسخ الخادم', value: numberOr(settings?.instances, NOUNS.instance), latin: false, note: 'عدد النسخ اللي حدود المعدل بتتقسم عليها.' },
    {
      key: 'sharedState',
      label: 'الحالة المشتركة',
      value: settings?.sharedState === 'database' ? 'قاعدة البيانات' : settings?.sharedState === 'memory' ? 'ذاكرة كل نسخة' : MISSING,
      latin: false,
      note: 'مكان عدّادات محاولات الدخول والمهام: لازم «قاعدة البيانات» لو في أكتر من نسخة.',
    },
    { key: 'accountEmail', label: 'بريد الحسابات', value: yesNo(settings?.accountEmail?.enabled), latin: false, note: 'رسائل استرجاع كلمة السر وتأكيد البريد.' },
    { key: 'emailTransport', label: 'طريقة إرسال البريد', ...coded(MAIL_TRANSPORTS, settings?.accountEmail?.transport), note: 'القناة اللي الخادم بيبعت بيها الرسائل.' },
    { key: 'reminders', label: 'تذكير التجديد', value: yesNo(settings?.renewalReminders?.enabled), latin: false, note: 'رسالة للشركة قبل نهاية اشتراكها.' },
    {
      key: 'leadDays',
      label: 'مواعيد التذكير',
      value: Array.isArray(lead) && lead.length > 0 ? `قبل النهاية بـ ${countList(lead, NOUNS.day)}` : MISSING,
      latin: false,
      note: 'كام يوم قبل تاريخ النهاية بيتبعت التذكير.',
    },
    {
      key: 'accessToken',
      label: 'مدة جلسة الدخول القصيرة',
      value: typeof minutes === 'number' && Number.isFinite(minutes) ? countPhrase(Math.round(minutes / 60), NOUNS.minute) : MISSING,
      latin: false,
      note: 'بعدها المتصفح بيجدد الجلسة تلقائي من غير ما المستخدم يحس.',
    },
    { key: 'refreshToken', label: 'مدة البقاء مسجّل', value: numberOr(settings?.sessions?.refreshTokenTtlDays, NOUNS.day), latin: false, note: 'بعدها لازم تسجيل دخول من جديد.' },
    {
      key: 'trials',
      label: 'مدة التجربة',
      value: settings?.trials?.source === 'plan_version' ? 'من إصدار الباقة' : MISSING,
      latin: false,
      note: 'عدد أيام التجربة بيتحدد في كل باقة، مش إعداد عام.',
    },
  ]
}

// ---------------------------------------------------------------------------------------------
// أول دخول لموظف جديد (ADR-0048)
// ---------------------------------------------------------------------------------------------

export interface FirstPasswordProblems {
  current: string | null
  password: string | null
  confirm: string | null
}

/** مشاكل نموذج «غيّر كلمة السر الأولية»: الحالية مطلوبة، والجديدة لازم تختلف عنها (الخادم بيرفض نفس الكلمة). */
export function firstPasswordProblems(current: string, password: string, pair: { password: string | null; confirm: string | null }): FirstPasswordProblems {
  const same = current !== '' && pair.password === null && password === current
  return {
    current: current === '' ? 'اكتب كلمة السر اللي استلمتها.' : null,
    password: same ? 'اختار كلمة مختلفة عن اللي استلمتها.' : pair.password,
    confirm: pair.confirm,
  }
}

/** الحساب لسه بكلمة سر اختارها غيره؟ غياب الحقل (خادم أقدم) معناه لأ. */
export function mustChangePassword(user: { mustChangePassword?: boolean | null } | null | undefined): boolean {
  return user?.mustChangePassword === true
}

// ---------------------------------------------------------------------------------------------
// أسماء الأحداث في ملف الشركة
// ---------------------------------------------------------------------------------------------

/** الأحداث اللي قاموس سجل التدقيق العام لسه ما فيهوش اسم ليها (أحداث لوحة التحكم الجديدة). */
const ACTIVITY_LABELS: Readonly<Record<string, string>> = {
  'subscription.plan_changed': 'تغيير الباقة',
  'tenant.profile_updated': 'تعديل بيانات الشركة من المنصة',
  'tenant.contact_updated': 'تعديل بيانات التواصل من الشركة',
  'tenant.closed': 'إغلاق الشركة',
  'platform_user.created': 'إنشاء مستخدم منصة',
  'platform_user.role_changed': 'تغيير دور مستخدم منصة',
  'platform_user.disabled': 'تعطيل مستخدم منصة',
  'platform_user.enabled': 'تفعيل مستخدم منصة',
  'export.companies': 'تصدير قائمة الشركات',
  'export.renewals': 'تصدير قائمة التجديدات',
}

/**
 * اسم الحدث بالعربي. `known` هو قاموس سجل التدقيق العام (بيرجّع الكود نفسه لو مش عارفه). حدث مالوش اسم
 * في القاموسين بيتكتب «حدث آخر» ومعاه كوده، فمفيش حدث بيختفي ومفيش كود بيتعرض لوحده كأنه عنوان.
 */
export function activityLabel(code: string | null | undefined, known: (code: string) => string): string {
  if (typeof code !== 'string' || code.trim() === '') return MISSING
  const own = ACTIVITY_LABELS[code]
  if (own !== undefined) return own
  const general = known(code)
  return general === code ? `حدث آخر (${code})` : general
}
