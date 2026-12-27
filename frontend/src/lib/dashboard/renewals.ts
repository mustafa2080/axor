// التجديدات: الفلاتر وروابطها، كلام الأيام الباقية، ورسايل أخطاء التجديد.
import type { Renewal, RenewalBand, RenewalState, SubscriptionStatus, TenantStatus } from '@axor/contracts'
import { ApiError } from '../../api/client.ts'
import { daysPhrase } from '../day-ruler.ts'
import { errorMessage } from '../labels.ts'
import { searchQuery } from '../list-tools.ts'
import { NOUNS, countPhrase } from '../plural.ts'
import type { StatusKind } from '../ui-text.ts'
import { MISSING } from './missing.ts'
import { hashParam } from './navigation.ts'

// ---------- التجديدات: الفلاتر ----------

export type RenewalWindow = 7 | 14 | 30 | 'all'

export interface RenewalFilters {
  /** كلام من اسم الشركة. */
  search: string | null
  within: RenewalWindow
  includeOverdue: boolean
  productCode: string | null
  status: SubscriptionStatus | null
}

export const RENEWAL_WINDOWS: readonly RenewalWindow[] = [7, 14, 30, 'all']
export const DEFAULT_RENEWAL_FILTERS: RenewalFilters = { search: null, within: 30, includeOverdue: true, productCode: null, status: null }

/** الحالات اللي ليها معنى في قائمة التجديدات (الملغي مش بيتجدد من هنا). */
export const RENEWAL_STATUS_FILTERS: readonly SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'expired']

const PRODUCT_CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/

export function windowLabel(window: RenewalWindow): string {
  return window === 'all' ? 'الكل' : countPhrase(window, NOUNS.day)
}

/** باراميترات GET /admin/renewals (ونفسها لتصدير CSV). القيم الافتراضية بتتبعت صريحة عشان الرابط يوصف نفسه. */
export function renewalsQuery(filters: RenewalFilters): URLSearchParams {
  const query = new URLSearchParams({ within: String(filters.within), includeOverdue: filters.includeOverdue ? 'true' : 'false' })
  if (filters.search !== null) query.set('q', filters.search)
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
    search: searchQuery(hashParam(hash, 'q') ?? ''),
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
  if (merged.search !== null) query.set('q', merged.search)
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

/** أخطاء إضافة نظام لشركة (POST /admin/tenants/:id/subscriptions). */
export function addSystemError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'CONFLICT') return error.message.includes('not active') ? 'الشركة مش نشطة. أعد تفعيلها الأول.' : 'الشركة عندها النظام ده بالفعل. حدّث الصفحة وعدّل اشتراكها من صفه.'
    if (error.code === 'NOT_FOUND') return 'الباقة أو النظام مش متاح دلوقتي. اقفل النافذة وجرّب تاني.'
  }
  return errorMessage(error, 'subscription')
}

/** عدد أيام التجديد من نص الحقل: رقم صحيح من 1 لـ 1830 (حد الخادم)، أو null. */
export function parseRenewDays(text: string): number | null {
  if (!/^\d{1,4}$/.test(text.trim())) return null
  const days = Number(text.trim())
  return days >= 1 && days <= 1830 ? days : null
}
