// عرض القيم الاختيارية (نقي). قاعدة واحدة للواجهة كلها: القيمة الغايبة (null أو undefined أو نص فاضي) أو
// غير السليمة (تاريخ مش تاريخ، رقم NaN) بتتعرض «—»، وعمرها ما تتعرض كـ «null» أو «undefined» أو «NaN» أو
// «Invalid Date»، وعمرها ما ترمي خطأ يوقّع الصفحة (`Intl.DateTimeFormat.format` بيرمي RangeError على
// تاريخ غير سليم، و`new Date(null)` بيدّي 1970 من غير أي خطأ).

/** العلامة الموحّدة للقيمة الغايبة. */
export const EMPTY = '—'

// صيغة واحدة للتاريخ في الواجهة كلها: «2026/11/30»، ومع الوقت «2026/11/30 4:00 م». السنة أولاً عشان الترتيب
// ما يتلخبطش بين يوم وشهر، والنص من غير علامات اتجاه مخفية (العزل بيعمله `components/Value.tsx`).
const DATE_PARTS = new Intl.DateTimeFormat('en-u-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })

function partsOf(date: Date): { date: string; time: string } {
  const parts: Record<string, string> = {}
  for (const part of DATE_PARTS.formatToParts(date)) parts[part.type] = part.value
  const hour = Number(parts.hour) % 24
  const twelve = hour % 12 === 0 ? 12 : hour % 12
  return {
    date: `${parts.year ?? ''}/${parts.month ?? ''}/${parts.day ?? ''}`,
    // المسافة بين الوقت و«ص/م» غير قابلة للكسر: الحرف ما ينزلش سطر لوحده.
    time: `${twelve}:${parts.minute ?? '00'}\u00a0${hour < 12 ? 'ص' : 'م'}`,
  }
}
const NUMBER = new Intl.NumberFormat('ar-EG-u-nu-latn')

/** تاريخ سليم من نص ISO، أو null. `null` و`undefined` والنص الفاضي والقيم اللي مش نص: null. */
export function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(time)
}

/** «2026/11/30» بتوقيت المتصفح، أو «—». */
export function formatDate(value: unknown): string {
  const date = parseDate(value)
  return date === null ? EMPTY : partsOf(date).date
}

/** «2026/11/30 4:00 م»، أو «—». */
export function formatDateTime(value: unknown): string {
  const date = parseDate(value)
  if (date === null) return EMPTY
  const parts = partsOf(date)
  return `${parts.date} ${parts.time}`
}

/** «4:00 م» لوحده، أو «—». */
export function formatTime(value: unknown): string {
  const date = parseDate(value)
  return date === null ? EMPTY : partsOf(date).time
}

/** رقم صحيح للعرض، أو «—» لو مش رقم سليم. */
export function formatNumber(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? NUMBER.format(value) : EMPTY
}

/** نص للعرض، أو «—» لو غايب أو فاضي (بعد شيل المسافات). */
export function textOrEmpty(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : EMPTY
}

/** القيمة دي غايبة؟ (null أو undefined أو نص فاضي). للشروط في الواجهة. */
export function isMissing(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}
