// تقويم التجديدات: شبكة الشهر وأسماء الأيام.
import { MISSING } from './missing.ts'
import { hashParam } from './navigation.ts'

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
