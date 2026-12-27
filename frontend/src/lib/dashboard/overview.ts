// نظرة عامة: صحة الشركة، التوزيعات، شريط الأيام، والتوقعات.
import type { ForecastGroup, HealthLevel, HealthReasonCode, Renewal } from '@axor/contracts'
import { formatMoney } from '../money.ts'
import { NOUNS, countPhrase } from '../plural.ts'
import type { StatusKind } from '../ui-text.ts'
import { MISSING } from './missing.ts'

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
