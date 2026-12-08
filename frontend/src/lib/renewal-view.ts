// عرض عدّاد التجديد (ADR-0046 قسم 4، وADR-0047 في الخادم). نقي عشان يتختبر من غير متصفح.
// الأيام رقم جاي من الخادم (`renewal.daysRemaining`، بتوقيت المنصة). مفيش هنا أي حساب أيام من تواريخ.
import type { CompanySubscription, Renewal, RenewalBand, RenewalState, SubscriptionStatus } from '@axor/contracts'
import { cleanDays } from './day-ruler.ts'
import { formatDate, isMissing } from './format.ts'
import { NOUNS, countFigure } from './plural.ts'
import type { StatusKind } from './ui-text.ts'

const STATES: readonly RenewalState[] = ['trial', 'active', 'past_due', 'canceled', 'expired', 'no_end_date']
const BANDS: readonly RenewalBand[] = ['overdue', 'within_7', 'within_14', 'within_30', 'later', 'none']

const FROM_STATUS: Record<SubscriptionStatus, RenewalState> = {
  trialing: 'trial',
  active: 'active',
  past_due: 'past_due',
  canceled: 'canceled',
  expired: 'expired',
}

export const renewalStateLabel: Record<RenewalState, string> = {
  trial: 'تجربة',
  active: 'نشط',
  past_due: 'متأخر السداد',
  canceled: 'ملغي',
  expired: 'منتهي',
  no_end_date: 'من غير تاريخ انتهاء',
}

/** اللي الشاشة محتاجاه من الاشتراك. كل حاجة فيه ممكن تغيب (خادم أقدم، أو رد ناقص). */
export type RenewalSource = Pick<CompanySubscription, 'status'> & {
  renewal?: Partial<Renewal> | null
  version?: { trialDays?: number | null } | null
}

export interface RenewalView {
  state: RenewalState
  /** خصائص `DayRulerCountdown`. */
  totalDays: number | null
  daysRemaining: number | null
  rulerStatus: 'cancelled' | 'expired' | null
  /** تاريخ النهاية نص جاهز، أو null لو مفيش تاريخ سليم. */
  endLabel: string | null
  /** مربع الحالة وكلمته. */
  statusKind: StatusKind
  statusLabel: string
  /** عنوان العدّاد: إيه الفترة اللي بتتعدّ. */
  periodLabel: string
  /** محتاج تصرّف من الشركة (لون الهوية أو الخطر في الملاحظة). */
  attention: boolean
  /** الجملة الصريحة: التجديد بيتم عن طريق إدارة المنصة (مفيش دفع أونلاين). */
  note: string
}

function stateOf(source: RenewalSource): RenewalState {
  const declared = source.renewal?.state
  if (typeof declared === 'string' && STATES.includes(declared)) return declared
  return FROM_STATUS[source.status] ?? 'no_end_date'
}

function bandOf(source: RenewalSource): RenewalBand {
  const declared = source.renewal?.band
  return typeof declared === 'string' && BANDS.includes(declared) ? declared : 'none'
}

/**
 * نموذج العرض لاشتراك واحد. القيم الغايبة أو غير السليمة (renewal نفسه غايب، أيام مش رقم، تاريخ مش تاريخ)
 * بتتحوّل لحالة «من غير تاريخ انتهاء» أو لكلمة الحالة لوحدها؛ عمرها ما توصل للشاشة كـ null أو NaN.
 */
export function renewalView(source: RenewalSource): RenewalView {
  const state = stateOf(source)
  const band = bandOf(source)
  const days = cleanDays(source.renewal?.daysRemaining)
  const formatted = formatDate(source.renewal?.endsAt)
  const endLabel = isMissing(source.renewal?.endsAt) || formatted === '—' ? null : formatted
  const trialDays = cleanDays(source.version?.trialDays)
  // طول الفترة معروف للتجربة بس (أيام التجربة في نسخة الباقة). غير كده المسطرة بتبدأ من النهارده.
  const totalDays = source.status === 'trialing' && trialDays !== null && trialDays >= 1 ? trialDays : null
  const trial = state === 'trial' || (state !== 'active' && source.status === 'trialing')
  const periodLabel = trial ? 'التجربة المجانية' : 'فترة الاشتراك'
  const base = { state, totalDays, endLabel, periodLabel, statusLabel: renewalStateLabel[state] }
  const until = endLabel === null ? '' : ` قبل ${endLabel}`

  switch (state) {
    case 'canceled':
      return {
        ...base,
        daysRemaining: days,
        rulerStatus: 'cancelled',
        statusKind: 'ended',
        attention: false,
        note: 'الاشتراك ده اتلغى. للتفعيل من جديد كلّم إدارة المنصة.',
      }
    case 'expired':
      return {
        ...base,
        daysRemaining: days,
        rulerStatus: 'expired',
        statusKind: 'ended',
        attention: true,
        note: trial
          ? 'التجربة انتهت. عشان تكمّل على النظام كلّم إدارة المنصة تفعّل الاشتراك.'
          : 'الاشتراك انتهى. للتجديد كلّم إدارة المنصة.',
      }
    case 'past_due':
      return {
        ...base,
        daysRemaining: days,
        rulerStatus: null,
        statusKind: 'danger',
        attention: true,
        note: 'فيه تأخير في السداد. كلّم إدارة المنصة عشان الوصول ما يتقفلش.',
      }
    case 'no_end_date':
      return {
        ...base,
        daysRemaining: null,
        rulerStatus: null,
        statusKind: 'active',
        attention: true,
        note: 'مفيش تاريخ انتهاء مسجّل للاشتراك ده. كلّم إدارة المنصة عشان تحدد المدة.',
      }
    case 'trial':
    case 'active': {
      // الحالة شغّالة لكن الرقم غايب أو سالب (رد ناقص): نعرض الكلام من غير رقم، مش رقم غلط.
      const remaining = days !== null && days >= 0 ? days : null
      const soon = band === 'within_7' || (remaining !== null && remaining <= 7)
      const note =
        remaining === 0
          ? `${trial ? 'التجربة' : 'الفترة'} بتنتهي النهارده. كلّم إدارة المنصة ${trial ? 'عشان تفعّل الاشتراك' : 'للتجديد'}.`
          : trial
            ? `مفيش دفع أونلاين: عشان تكمّل بعد التجربة كلّم إدارة المنصة تفعّل الاشتراك${until}.`
            : `مفيش دفع أونلاين: التجديد بيتم عن طريق إدارة المنصة. كلّمهم${until}.`
      return {
        ...base,
        daysRemaining: remaining,
        rulerStatus: null,
        // التجربة مربعها فاضي دايمًا (8.1): قرب النهاية بيبان في الرقم والمسطرة والملاحظة.
        statusKind: state === 'trial' ? 'pending' : soon ? 'attention' : 'active',
        attention: soon,
        note,
      }
    }
  }
}

/**
 * أقرب تجديد بين الاشتراكات الشغّالة (تجربة أو نشط أو متأخر السداد) اللي ليها رقم أيام: للرقم الرئيسي في
 * رأس الصفحة. null لو مفيش ولا واحد.
 */
export function nearestRenewal<T extends RenewalSource>(items: readonly T[] | null | undefined): { item: T; days: number } | null {
  let best: { item: T; days: number } | null = null
  for (const item of items ?? []) {
    const view = renewalView(item)
    if (view.state !== 'trial' && view.state !== 'active' && view.state !== 'past_due') continue
    if (view.daysRemaining === null) continue
    if (best === null || view.daysRemaining < best.days) best = { item, days: view.daysRemaining }
  }
  return best
}

/**
 * المقاعد المستخدمة من حد الباقة كرقم لرأس الصفحة: «3» ووحدته «من 25»، أو «من غير حد». undefined لو المقاعد
 * غايبة أو رقمها غير سليم (الرقم ما بيتعرضش خالص بدل ما يتعرض غلط).
 */
export function seatFigure(
  seats: { used?: unknown; limit?: unknown } | null | undefined,
): { value: number; unit: string; label: string } | undefined {
  const used = cleanDays(seats?.used)
  if (used === null || used < 0) return undefined
  const limit = cleanDays(seats?.limit)
  return { value: used, unit: limit === null || limit < 0 ? 'من غير حد' : `من ${limit}`, label: 'المقاعد المستخدمة' }
}

/** رقم رأس صفحة ملف الشركة: الأيام الباقية على أقرب تجديد (من الخادم). undefined لو مفيش اشتراك شغّال بتاريخ. */
export function profileFigure(
  profile: { subscriptions?: readonly RenewalSource[] | null } | null | undefined,
): { value: number | string | null; unit: string | undefined; words: boolean; label: string } | undefined {
  const nearest = nearestRenewal(profile?.subscriptions)
  if (nearest === null) return undefined
  if (nearest.days < 0) return { ...countFigure(-nearest.days, NOUNS.day), label: 'متأخر على التجديد' }
  if (nearest.days === 0) return { value: 'النهارده', unit: undefined, words: true, label: 'أقرب تجديد' }
  return { ...countFigure(nearest.days, NOUNS.day), label: 'باقي على أقرب تجديد' }
}
