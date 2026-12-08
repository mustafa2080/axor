// العدّ بالعربي (نقي). قاعدة واحدة لكل عدّاد في الواجهة:
//   1 → «اشتراك واحد»   2 → «اشتراكين»   3 لـ 10 → «5 اشتراكات»   11 فأكتر (وصفر) → «11 اشتراك»
// الأرقام لاتينية بفواصل. أي رقم غير سليم (NaN، ما لا نهاية، مش رقم) بيرجّع «غير محدد» بدل «NaN اشتراك».
import { formatNumber } from './format.ts'

export interface Noun {
  /** المفرد: «اشتراك». بيتستخدم مع 11 فأكتر ومع الصفر. */
  one: string
  /** المثنى: «اشتراكين». */
  two: string
  /** الجمع مع 3 لـ 10: «اشتراكات». */
  few: string
  /** المعدود مؤنث («تجربة واحدة» مش «تجربة واحد»). */
  feminine?: boolean
}

const noun = (one: string, two: string, few: string, feminine = false): Noun => ({ one, two, few, feminine })

export const NOUNS = {
  day: noun('يوم', 'يومين', 'أيام'),
  subscription: noun('اشتراك', 'اشتراكين', 'اشتراكات'),
  trial: noun('تجربة', 'تجربتين', 'تجارب', true),
  result: noun('نتيجة', 'نتيجتين', 'نتائج', true),
  instance: noun('نسخة', 'نسختين', 'نسخ', true),
  company: noun('شركة', 'شركتين', 'شركات', true),
  member: noun('عضو', 'عضوين', 'أعضاء'),
  seat: noun('مقعد', 'مقعدين', 'مقاعد'),
  plan: noun('باقة', 'باقتين', 'باقات', true),
  system: noun('نظام', 'نظامين', 'أنظمة'),
  row: noun('صف', 'صفين', 'صفوف'),
  minute: noun('دقيقة', 'دقيقتين', 'دقايق', true),
  second: noun('ثانية', 'ثانيتين', 'ثواني', true),
  user: noun('مستخدم', 'مستخدمين', 'مستخدمين'),
  question: noun('سؤال', 'سؤالين', 'أسئلة'),
  paragraph: noun('فقرة', 'فقرتين', 'فقرات', true),
  event: noun('حدث', 'حدثين', 'أحداث'),
  version: noun('إصدار', 'إصدارين', 'إصدارات'),
  session: noun('جلسة', 'جلستين', 'جلسات', true),
  branch: noun('فرع', 'فرعين', 'فروع'),
  warehouse: noun('مخزن', 'مخزنين', 'مخازن'),
  driver: noun('مندوب', 'مندوبين', 'مناديب'),
  vehicle: noun('مركبة', 'مركبتين', 'مركبات', true),
  customer: noun('عميل', 'عميلين', 'عملاء'),
  product: noun('منتج', 'منتجين', 'منتجات'),
  order: noun('طلب', 'طلبين', 'طلبات'),
  shipment: noun('شحنة', 'شحنتين', 'شحنات', true),
  invoice: noun('فاتورة', 'فاتورتين', 'فواتير', true),
  activity: noun('نشاط', 'نشاطين', 'أنشطة'),
  device: noun('جهاز', 'جهازين', 'أجهزة'),
} as const satisfies Record<string, Noun>

export const MISSING_COUNT = 'غير محدد'

function whole(count: unknown): number | null {
  return typeof count === 'number' && Number.isFinite(count) ? Math.floor(Math.abs(count)) : null
}

/** الكلمة لوحدها بالصيغة اللي تناسب الرقم (للرقم المكتوب في عنصر لوحده جنبها): «أيام» مع 3 لـ 10، وإلا «يوم». */
export function countUnit(count: unknown, item: Noun): string {
  const n = whole(count)
  return n !== null && n >= 3 && n <= 10 ? item.few : item.one
}

/** الجملة كاملة: «اشتراك واحد»، «اشتراكين»، «5 اشتراكات»، «11 اشتراك»، «0 اشتراك». `tail` كلمة بعد المعدود («في الشهر»). */
export function countPhrase(count: unknown, item: Noun, tail = ''): string {
  const n = whole(count)
  if (n === null) return MISSING_COUNT
  const suffix = tail.trim() === '' ? '' : ` ${tail.trim()}`
  if (n === 1) return `${item.one} ${item.feminine === true ? 'واحدة' : 'واحد'}${suffix}`
  if (n === 2) return `${item.two}${suffix}`
  return `${formatNumber(n)} ${countUnit(n, item)}${suffix}`
}

/**
 * نفس الجملة مقسومة لرقم كبير ووحدته (`Figure`): مع 1 و2 مفيش رقم يتكتب جنب الكلمة («2 يوم» و«2 يومين»
 * الاتنين غلط)، فالكلمة نفسها هي القيمة (`words: true`).
 */
export function countFigure(count: unknown, item: Noun): { value: number | string | null; unit: string | undefined; words: boolean } {
  const n = whole(count)
  if (n === null) return { value: null, unit: undefined, words: false }
  if (n === 1 || n === 2) return { value: countPhrase(n, item), unit: undefined, words: true }
  return { value: n, unit: countUnit(n, item), words: false }
}

/**
 * قائمة أعداد بوحدة واحدة: «14 و7 أيام» (الوحدة بتتبع آخر رقم). لو فيها 1 أو 2 كل عدد بيتكتب بجملته
 * («7 أيام ويوم واحد») عشان ما يطلعش «7 و1 يوم». قائمة فاضية: «غير محدد».
 */
export function countList(counts: readonly unknown[], item: Noun): string {
  const clean = counts.map(whole).filter((n): n is number => n !== null)
  const last = clean.at(-1)
  if (last === undefined) return MISSING_COUNT
  if (clean.length === 1) return countPhrase(last, item)
  if (clean.some((n) => n === 1 || n === 2)) return clean.map((n) => countPhrase(n, item)).join(' و')
  return `${clean.map((n) => formatNumber(n)).join(' و')} ${countUnit(last, item)}`
}
