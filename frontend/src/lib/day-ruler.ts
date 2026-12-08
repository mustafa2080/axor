// مسطرة الأيام (ADR-0046، المرجع قسم 4): الحسابات النقية للهندسة والجمل. المكوّن في components/DayRuler.tsx.
// الأيام أرقام جاية من الخادم (`totalDays`, `daysRemaining`). مفيش هنا أي حساب أيام من تواريخ.
import { NOUNS, countPhrase, countUnit } from './plural.ts'

export type RulerDirection = 'rtl' | 'ltr'

/** مقاسات الرسمة بوحدات الـ viewBox (= px بالحجم الطبيعي). */
export const RULER = {
  /** هامش على الطرفين عشان رقم أول وآخر علامة ما يتقصّش. */
  pad: 12,
  height: 40,
  /** خط القاعدة. */
  baseY: 34,
  /** أول العلامة القصيرة والطويلة (آخرهم خط القاعدة). */
  minorY: 28,
  majorY: 18,
  /** علامة «النهارده»: بطول الرسمة كلها. */
  todayY: 14,
  /** خط قاعدة الأرقام فوق العلامات الطويلة. */
  labelY: 11,
  /** مربع العلامة في شريط التجديدات (نفس مربع الحالة). */
  mark: 8,
  stripHeight: 24,
} as const

export interface RulerTick {
  day: number
  x: number
  major: boolean
  /** رقم اليوم فوق العلامة الطويلة، أو null. */
  label: string | null
}

export interface RulerGeometry {
  totalDays: number
  /** كل علامة بتمثّل كام يوم: 1 أو 7 أو 30 (المدد الطويلة ما بتترسمش علامة لكل يوم). */
  unit: 1 | 7 | 30
  width: number
  height: number
  startX: number
  endX: number
  /** منطقة المتأخر قبل «النهارده»: عدد خاناتها (0 = مفيش) وموضع حافتها البعيدة. */
  leadDays: number
  leadX: number
  ticks: RulerTick[]
}

/** المقياس الموحّد: كل مسطرة عدّ تنازلي أو جدول بتقيس 30 يوم من النهارده، فأي مسطرتين جنب بعض بيتقارنوا. */
export const SCALE_DAYS = 30
/** منطقة المتأخر في مسطرة العدّ التنازلي: 7 أيام قبل النهارده (التأخير الأكبر بيتثبّت على حافتها). */
export const OVERDUE_DAYS = 7
/** منطقة المتأخر في عمود الجدول: 7 أيام بنفس تدريج المقياس؛ التأخير الأكبر بيتثبّت على حافتها ومعاه «+». */
export const OVERDUE_SLOTS = 7

/** عدد أيام صحيح سليم (بيتقرّب لتحت)، أو null لأي حاجة تانية (null، undefined، NaN، نص، ما لا نهاية). */
export function cleanDays(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : null
}

const MAX_DAYS = 3660
/** أقل مسافة (px) بين رقم آخر يوم والرقم اللي قبله. */
const LABEL_GAP = 36

/** موضع اليوم على المحور. الوقت بيمشي من حافة البداية للنهاية: من اليمين للشمال في RTL. */
export function dayX(day: number, geometry: Pick<RulerGeometry, 'totalDays' | 'startX' | 'endX'>): number {
  if (geometry.totalDays <= 0) return geometry.startX
  // اليوم السالب (متأخر) بيقع على الناحية التانية من «النهارده» بنفس التدريج.
  return geometry.startX + ((geometry.endX - geometry.startX) * day) / geometry.totalDays
}

/**
 * هندسة مسطرة طولها `totalDays` يوم. `extraDays` أيام زيادة بعد النهاية (للتأخير). القيم غير السليمة أو
 * الأقل من 1 بترجع null (مفيش مسطرة تترسم). المدة بتتقصّ على 10 سنين عشان رقم غلط ما يرسمش آلاف العلامات.
 */
export function rulerGeometry(
  totalDays: unknown,
  options: { direction?: RulerDirection; extraDays?: number; pitch?: number; leadDays?: number } = {},
): RulerGeometry | null {
  const clean = cleanDays(totalDays)
  if (clean === null || clean < 1) return null
  const total = Math.min(clean, MAX_DAYS)
  const extra = Math.max(0, Math.min(cleanDays(options.extraDays) ?? 0, total))
  const unit = total <= 62 ? 1 : total <= 434 ? 7 : 30
  const pitch = options.pitch ?? (unit === 1 && total <= 31 ? 16 : 8)
  const perDay = pitch / unit
  const lead = Math.max(0, Math.min(cleanDays(options.leadDays) ?? 0, 31))
  const leadWidth = lead * perDay
  const span = (total + extra) * perDay + leadWidth
  const width = Math.ceil(span + RULER.pad * 2)
  const rtl = (options.direction ?? 'rtl') === 'rtl'
  const startX = rtl ? width - RULER.pad - leadWidth : RULER.pad + leadWidth
  const endX = rtl ? startX - total * perDay : startX + total * perDay
  const base = { totalDays: total, startX, endX }
  const majorEvery = unit === 1 ? 7 : unit === 7 ? 28 : 180
  // في المدد الطويلة مش كل علامة طويلة بتاخد رقم (كل 12 أسبوع، أو كل سنة)، عشان الأرقام ما تتزاحمش.
  const labelEvery = unit === 1 ? 7 : unit === 7 ? 84 : 360
  const ticks: RulerTick[] = []
  for (let day = 0; day <= total; day += unit) {
    ticks.push({ day, x: dayX(day, base), major: day % majorEvery === 0, label: day > 0 && day % labelEvery === 0 ? String(day) : null })
  }
  // آخر يوم دايماً علامة طويلة برقمه (المدة كلها). لو رقم قبله قريب منه قوي، الرقم اللي قبله هو اللي بيتشال.
  let last = ticks.at(-1)
  if (last === undefined || last.day !== total) {
    last = { day: total, x: dayX(total, base), major: true, label: null }
    ticks.push(last)
  }
  last.major = true
  last.label = String(total)
  for (const tick of ticks) {
    if (tick !== last && tick.label !== null && (total - tick.day) * perDay < LABEL_GAP) tick.label = null
  }
  return { ...base, unit, width, height: RULER.height, leadDays: lead, leadX: rtl ? startX + leadWidth : startX - leadWidth, ticks }
}

/** «14 يوم»، «يوم واحد»، «يومين»، «3 أيام». للجمل (الرقم جوه الجملة). */
export function daysPhrase(days: number): string {
  return countPhrase(days, NOUNS.day)
}

/** وحدة الأيام لوحدها جنب رقم كبير: «يوم» أو «أيام». */
export function daysUnit(days: number): string {
  return countUnit(days, NOUNS.day)
}

// ---------- 1. العدّ التنازلي (countdown): 30 يوم من النهارده، والباقي متعلّم ----------

export type CountdownState = 'active' | 'today' | 'overdue' | 'no-end' | 'cancelled' | 'expired'

export interface CountdownModel {
  state: CountdownState
  /**
   * true = المسطرة بتترسم: مقياس 30 يوم من النهارده + منطقة المتأخر. false = كلام بس (من غير تاريخ انتهاء،
   * الباقي أكتر من 30 يوم، ملغي، منتهي). المقياس واحد دايماً، فمسطرتين جنب بعض بيتقارنوا.
   */
  ruler: boolean
  /** موضع يوم النهاية على المقياس: 0..30 باقي، وسالب للتأخير (بيتثبّت على -7). */
  endDay: number
  /** الرقم الكبير: الأيام الباقية، أو أيام التأخير. null لو مفيش رقم يتعرض. */
  figure: number | null
  /** الجملة اللي بتقول نفس المعلومة بالكلام. */
  words: string
  ariaLabel: string
}

/**
 * نموذج العدّ التنازلي من رقم الخادم (`daysRemaining`). `status` الحالة المعلنة لو الاشتراك ملغي أو منتهي.
 * - غايب: «من غير تاريخ انتهاء»، كلام بس.
 * - أكتر من 30: الرقم والجملة من غير مسطرة (برا المقياس).
 * - 0..30: المسطرة، والجزء من النهارده ليوم النهاية متعلّم. صفر: «ينتهي اليوم».
 * - سالب: «متأخر» بلون الخطر، والعلامة في منطقة المتأخر على الناحية التانية من «النهارده».
 */
export function countdownModel(input: { daysRemaining: unknown; status?: 'cancelled' | 'expired' | null }): CountdownModel {
  const remaining = cleanDays(input.daysRemaining)
  const closed = input.status === 'cancelled' || input.status === 'expired' ? input.status : null
  if (closed !== null) {
    const word = closed === 'cancelled' ? 'ملغي' : 'منتهي'
    return { state: closed, ruler: false, endDay: 0, figure: null, words: word, ariaLabel: `الاشتراك ${word}` }
  }
  if (remaining === null) {
    return { state: 'no-end', ruler: false, endDay: 0, figure: null, words: 'من غير تاريخ انتهاء', ariaLabel: 'من غير تاريخ انتهاء' }
  }
  if (remaining < 0) {
    const late = -remaining
    const words = `متأخر ${daysPhrase(late)}`
    return { state: 'overdue', ruler: true, endDay: -Math.min(late, OVERDUE_DAYS), figure: late, words, ariaLabel: `انتهت الفترة، ${words}` }
  }
  if (remaining === 0) {
    return { state: 'today', ruler: true, endDay: 0, figure: 0, words: 'ينتهي اليوم', ariaLabel: 'تنتهي اليوم' }
  }
  const words = `باقي ${daysPhrase(remaining)}`
  if (remaining > SCALE_DAYS) return { state: 'active', ruler: false, endDay: remaining, figure: remaining, words, ariaLabel: words }
  return { state: 'active', ruler: true, endDay: remaining, figure: remaining, words, ariaLabel: `${words} على مقياس ${daysPhrase(SCALE_DAYS)}` }
}

// ---------- 3. الشريط (strip): مسطرة 30 يوم كرأس عمود، وعلامة لكل صف ----------

export type MarkTone = 'normal' | 'attention' | 'danger' | 'ended'

export interface MarkModel {
  /** null = مفيش علامة تترسم (من غير تاريخ، أو برا المدى). */
  x: number | null
  tone: MarkTone
  /** الجملة: «اليوم»، «بعد 9 أيام»، «متأخر 3 أيام»، «بعد أكتر من 30 يوم»، «من غير تاريخ». */
  words: string
  /** التأخير أكبر من منطقة المتأخر: العلامة على حافتها ومعاها «+». */
  capped: boolean
}

/**
 * علامة صف على مسطرة `geometry`: يوم التجديد بعد كام يوم من النهارده. السالب متأخر: علامته في منطقة المتأخر
 * (الناحية التانية من «النهارده») على بُعد أيام التأخير بنفس التدريج، وبتتثبّت على حافة المنطقة لو التأخير
 * أكبر منها (`capped`). مسطرة من غير منطقة متأخر: العلامة على «النهارده» نفسها.
 */
export function markModel(day: unknown, geometry: RulerGeometry, attentionWithin = 7): MarkModel {
  const clean = cleanDays(day)
  if (clean === null) return { x: null, tone: 'ended', words: 'من غير تاريخ', capped: false }
  if (clean < 0) {
    const late = -clean
    const capped = late > geometry.leadDays
    return { x: capped ? geometry.leadX : dayX(-late, geometry), tone: 'danger', words: `متأخر ${daysPhrase(late)}`, capped: capped && geometry.leadDays > 0 }
  }
  if (clean > geometry.totalDays) return { x: null, tone: 'normal', words: `بعد أكتر من ${daysPhrase(geometry.totalDays)}`, capped: false }
  const tone = clean <= attentionWithin ? 'attention' : 'normal'
  return { x: dayX(clean, geometry), tone, words: clean === 0 ? 'اليوم' : `بعد ${daysPhrase(clean)}`, capped: false }
}
