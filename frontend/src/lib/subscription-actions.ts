import type { SubscriptionStatus } from '../api/subscriptions.ts'

export type SubscriptionAction = 'activate' | 'extend' | 'cancel'

/**
 * العمليات المتاحة لكل حالة. نفس جدول الانتقالات في الباك (subscription-state.ts)؛ الخادم هو
 * اللي بيفرضه فعلاً، والواجهة بتخفي الأزرار اللي هتترفض بس.
 */
export function availableActions(status: SubscriptionStatus): SubscriptionAction[] {
  switch (status) {
    // «تفعيل» مش بيتعرض على اشتراك شغّال أو تجربة (docs/api/dashboard.md): الخادم بيقبله بس بيحط تاريخ النهاية
    // بالظبط وممكن يقصّر المدة. التجديد (‎/renew) من جدول التجديدات أو ملف الشركة.
    case 'trialing':
      return ['extend', 'cancel']
    case 'active':
      return ['cancel']
    case 'past_due':
      return ['activate', 'cancel']
    case 'canceled':
    case 'expired':
      return ['activate']
  }
}

const DAY_MS = 86_400_000
/** نفس حد الباك (MAX_ACTIVATION_YEARS = 5). */
const MAX_DAYS_AHEAD = 365 * 5

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** تاريخ بعد `days` يوم بصيغة YYYY-MM-DD (بتوقيت الجهاز) لقيمة <input type="date"> الافتراضية. */
export function dateInputValue(now: Date, days: number): string {
  const date = new Date(now.getTime() + days * DAY_MS)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * بيحوّل تاريخ من <input type="date"> لنهاية اليوم ده (23:59:59 بتوقيت الجهاز) بصيغة ISO.
 * بيرجّع null لو التاريخ غلط، أو مش في المستقبل، أو أبعد من 5 سنين.
 */
export function periodEndIso(value: string, now: Date): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match === null) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const end = new Date(year, month - 1, day, 23, 59, 59)
  // new Date بيصحّح 31 فبراير لـ 3 مارس؛ لازم الرجوع يطلع نفس اليوم.
  if (end.getFullYear() !== year || end.getMonth() !== month - 1 || end.getDate() !== day) return null
  if (end.getTime() <= now.getTime()) return null
  if (end.getTime() > now.getTime() + MAX_DAYS_AHEAD * DAY_MS) return null
  return end.toISOString()
}

/** اللي الشاشة عارفاه عن الاشتراك قبل التجديد. `periodEnd` هي نهاية الفترة **المخزّنة** (`currentPeriodEnd`)؛ undefined = مش معروفة. */
export interface RenewCurrent {
  status: string | null | undefined
  periodEnd: string | null | undefined
}

export type RenewChoice = { days: number | null } | { until: string }

/**
 * النهاية الجديدة اللي الخادم هيحسبها للتجديد (نفس قاعدة `POST /admin/subscriptions/:id/renew` في
 * docs/api/dashboard.md): بتاريخ = نهاية اليوم ده؛ بأيام = من النهاية الحالية لو الاشتراك لسه شغّال (تجريبي
 * أو نشط وتاريخه جاي)، وإلا من دلوقتي. بيرجّع null (ما يتعرضش حاجة) لو المدخل غلط، أو النتيجة مش في المستقبل
 * أو أبعد من 5 سنين، أو لو الحساب محتاج نهاية الفترة المخزّنة والشاشة مش عارفاها: مفيش تخمين.
 */
export function renewedEnd(choice: RenewChoice, current: RenewCurrent | undefined, now: Date): Date | null {
  if (!Number.isFinite(now.getTime())) return null
  if ('until' in choice) {
    const iso = periodEndIso(choice.until, now)
    return iso === null ? null : new Date(iso)
  }
  const days = choice.days
  if (days === null || !Number.isInteger(days) || days < 1 || days > 1830) return null
  if (current === undefined) return null
  const { status, periodEnd } = current
  let base: number
  if (status === 'active' || status === 'trialing') {
    // شغّال على الورق: محتاجين النهاية المخزّنة عشان نعرف هي جاية ولا فاتت.
    if (periodEnd === undefined) return null
    const stored = periodEnd === null ? Number.NaN : new Date(periodEnd).getTime()
    if (periodEnd !== null && !Number.isFinite(stored)) return null
    base = periodEnd !== null && stored > now.getTime() ? stored : now.getTime()
  } else if (status === 'past_due' || status === 'expired' || status === 'canceled') {
    base = now.getTime()
  } else {
    return null
  }
  const end = base + days * DAY_MS
  if (end <= now.getTime() || end > now.getTime() + MAX_DAYS_AHEAD * DAY_MS) return null
  return new Date(end)
}

/** اسم الإجراء في الصف. */
export function actionLabel(action: SubscriptionAction): string {
  if (action === 'extend') return 'تمديد التجربة'
  if (action === 'cancel') return 'إلغاء الاشتراك'
  return 'تفعيل'
}

